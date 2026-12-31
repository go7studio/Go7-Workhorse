# Called only from verify-stream.ps1 after Dev identity and the empty project have been checked.
# Two real Grok calls. The caller joins each result, with no extra synthesis turn.
function Invoke-MissionCheck([Parameter(Mandatory)][string] $ParentId) {
  $passes = [Collections.Generic.List[object]]::new()
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $manifest = @{
    id='check-'+[guid]::NewGuid().ToString('N')
    mode='adaptive'; objective='Verify bakery distribution'; acceptanceCriteria=@('Report whole loaves per shop')
    iteration=1; maxIterations=2; previousWorkerIds=@(); phase='scout'
  }
  $inspector = @{action='browser-add'; name='probe'; message='inspect'}
  $passed = $false
  $lastPaint = -21000
  try {
    $null = Invoke-StreamCheck @{action='browser-add';name='probe';message='mission-on';chat=$ParentId}
    $start = Invoke-StreamCheck $inspector
    if (!$start.chip -or !$start.mission -or $start.cap -ne 50000 -or $start.session -cne $ParentId) {
      throw 'Mission chip or token cap did not apply.'
    }
    $previous = $null
    foreach ($n in 1,2) {
      if ($Capture) {
        $null = Invoke-StreamCheck @{action='browser-add';name='probe';message='record'}
        $lastPaint=$clock.ElapsedMilliseconds
      }
      $request = @{
        fromSessionId=$ParentId; exposureProfile='external-runtime'; mission=$true; missionIteration=$manifest
        provider='grok'; model='grok-4.7'; allowedBots=@('Grok'); wait=$false; seed='fresh'; computer=$false
        folder=(Resolve-Path -LiteralPath $Folder).Path; isolation='shared'; sandbox='read-only'; permission='ask'
        timeoutSeconds=90; description='Calculate bread distribution'
        message='Text only. No tools or delegation. Divide 282 loaves equally between 6 shops. Give the result, a one-sentence check and the final word BAKERY.'
      }
      if ($previous) {
        $manifest.iteration=2
        $manifest.previousWorkerIds=@($previous)
        $manifest.phase='review'
        $request.missionContinuation=@{previousWorkerIds=@($previous);completedWorkerIds=@($previous);previousPass=1}
        $request.description='Review the bread distribution'
        $request.message='Text only, no tools or delegation. Check the prior result of 47 loaves per shop, from 282 loaves for 6 shops. Verify by multiplication. State the result and end with BAKERY.'
      }
      $result = Invoke-RestMethod -Uri "$($record.url)/spawn" -Method Post -ContentType 'application/json' -TimeoutSec 15 -MaximumRedirection 0 -Headers @{
        Authorization = "Bearer $($record.token)"
      } -Body ($request | ConvertTo-Json -Compress -Depth 8)
      $receipt = $result.text | ConvertFrom-Json
      if (!$receipt.childSessionId) { throw 'No child returned.' }
      $started=$clock.ElapsedMilliseconds
      $pass=[ordered]@{number=$n;phase=$manifest.phase;activeSeen=$false;clipped=$false;stored=$false}
      $passes.Add($pass)
      do {
        if ($Capture -and $clock.ElapsedMilliseconds - $lastPaint -gt 20100) {
          try { $null=Invoke-StreamCheck @{action='browser-add';name='probe';message='record'} }
          catch { Write-Warning 'Capture interrupted. Continue sampling.'; $Capture=$false }
          $lastPaint=$clock.ElapsedMilliseconds
        }
        $desk=Invoke-StreamCheck $inspector
        if ($desk.session -cne $ParentId) { throw 'Chat changed during mission.' }
        if ($desk.clipped) { $pass.clipped=$true }
        if ($desk.iteration -eq $n -and $desk.progressVisible -and $desk.progress -like "*Pass $n of 2*0 of 1 complete*1 active*") {
          $pass.activeSeen=$true
          $pass.activeLabel=$desk.progress
        }
        if ($desk.iteration -eq $n -and $desk.rows.Count -eq 1 -and $desk.rows[0] -eq 'completed') { break }
        if ($desk.workers.status -contains 'needs-input' -or $desk.rows -match '^(failed|interrupted|cancelled|timed-out)$') {
          throw 'Worker needs attention. No approval granted.'
        }
        Start-Sleep -Milliseconds 350
      } while ($clock.ElapsedMilliseconds - $started -lt 1000 * $TimeoutSeconds)
      $pass.elapsedMs=$clock.ElapsedMilliseconds - $started
      $pass.endLabel=$desk.progress
      $pass.visual=($desk.progressVisible -and $desk.phase -eq $manifest.phase -and
        $desk.progress -like "*Pass $n of 2*1 of 1 complete*" -and !$pass.clipped)
      if (!$pass.visual -or !$pass.activeSeen) { throw 'Missing visible mission transition.' }
      # Poll only the Dev file, and retain only booleans. No prompts, reports or keys in the output.
      $until=$clock.ElapsedMilliseconds + 9000
      do {
        Start-Sleep -Milliseconds 750
        $state=Get-Content -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-state.json" -Raw | ConvertFrom-Json -Depth 100
        $child=$state.sessions | Where-Object id -CEQ $receipt.childSessionId
        $parent=$state.sessions | Where-Object id -CEQ $ParentId
        $pass.stored=($child.parentId -ceq $ParentId -and $child.agentRun.status -eq 'completed' -and
          $child.model -ceq $Model -and $child.agentRun.mission.id -ceq $manifest.id -and
          $parent.lineup.mission.iteration -eq $n -and $parent.lineup.mission.id -ceq $manifest.id -and
          $parent.lineup.rows.childId -ccontains $child.id -and $parent.missionCaps.maxTokens -eq 50000 -and
          (!$previous -or $child.agentRun.mission.previousWorkerIds -ccontains $previous))
      } while (!$pass.stored -and $clock.ElapsedMilliseconds -lt $until)
      $pass.answer=[bool]($child.messages | Where-Object {
        $_.role -eq 'assistant' -and !$_.kind -and $_.text -match '\b47\b' -and $_.text -match 'BAKERY'
      })
      $usage=@($state.usage | Where-Object { $_.sessionId -ceq $child.id -and $_.source -eq 'turn' })
      $pass.meterMatches=($usage.Count -eq 1 -and $usage[0].provider -ceq $child.provider -and
        $usage[0].model -ceq $child.model -and $usage[0].outputTokens -gt 0 -and
        $child.agentRun.outputTokensTotal -eq $usage[0].outputTokens -and
        $child.agentRun.cacheTokensTotal -eq $usage[0].cacheReadTokens -and
        $child.agentRun.budgetBaseline -eq $usage[0].inputTokens)
      if (!$pass.stored -or !$pass.answer) { throw 'Parent, child, handoff or answer did not persist.' }
      if (!$pass.meterMatches) { throw 'Expected one Grok turn and matching worker usage.' }
      $previous=$receipt.childSessionId
    }
    $passed=$true
  } finally {
    [ordered]@{version=$version;model=$Model;passed=$passed;passes=$passes} |
      ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutputPath -Encoding utf8
  }
}
