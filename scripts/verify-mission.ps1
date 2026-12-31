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
  $fingerprint=$null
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
    $fingerprint=Get-MissionFingerprint $state $parent
    $passed=$true
  } finally {
    [ordered]@{version=$version;model=$Model;passed=$passed;passes=$passes;fingerprint=$fingerprint;started=$main.StartTime.ToUniversalTime().Ticks.ToString()} |
      ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutputPath -Encoding utf8
  }
}

# Compare opaque fingerprints of the exact parent, mission, workers and usage receipts.
function Get-MissionFingerprint($State, $Parent) {
  $workers=@($State.sessions | Where-Object parentId -CEQ $Parent.id | Sort-Object id)
  $bills=@($State.usage | Where-Object { $_.sessionId -cin @($Parent.id)+@($workers.id) } | Sort-Object id)
  $keys=@($Parent.id, $Parent.lineup.mission.id) + @($workers.id) + @($bills.id)
  return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes(($keys -join '|'))))
}

function Test-MissionRestore([string] $Report) {
  $before=Get-Content -Raw -LiteralPath $Report | ConvertFrom-Json
  $started=$main.StartTime.ToUniversalTime().Ticks.ToString()
  if (!$before.passed -or !$before.fingerprint -or $before.started -eq $started) {
    throw 'Use a successful mission report from before an ordinary Dev restart.'
  }
  $state=Get-Content -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-state.json" -Raw | ConvertFrom-Json -Depth 100
  $path=(Resolve-Path -LiteralPath $Folder).Path
  $projects=@($state.projects | Where-Object { $_.name -match '^Desk check [0-9a-f]{8}$' -and $_.folders.path -contains $path })
  $parents=@($state.sessions | Where-Object { $_.projectId -ceq $projects[0].id -and !$_.parentId })
  if ($projects.Count -ne 1 -or $parents.Count -ne 1) { throw 'Expected one check project and a stored parent.' }
  $parent=$parents[0]
  if ((Get-MissionFingerprint $state $parent) -cne $before.fingerprint) { throw 'A parent, worker or receipt changed.' }
  $workers=@($state.sessions | Where-Object parentId -CEQ $parent.id | Sort-Object { $_.agentRun.mission.iteration })
  $selected=Invoke-StreamCheck @{action='select-chat';name='fast';chat=$parent.id}
  $until=[datetime]::UtcNow.AddSeconds(5)
  do {
    $desk=Invoke-StreamCheck @{action='browser-add';name='probe';message='inspect'}
    if ($desk.session -cne $parent.id) { throw 'Wrong active chat.' }
    if ($desk.progressVisible) { break }
    Start-Sleep -Milliseconds 180
  } while ([datetime]::UtcNow -lt $until)
  $checks=[ordered]@{
    sameRecords=$true
    noDraft=(!$parent.composerDraft -and !($parent.messages | Where-Object role -eq 'user'))
    linked=($workers.Count -eq 2 -and $workers[0].agentRun.mission.iteration -eq 1 -and
      $workers[1].agentRun.mission.iteration -eq 2 -and $workers[1].agentRun.mission.previousWorkerIds -ccontains $workers[0].id)
    completed=($desk.workers.Count -eq 2 -and !($desk.workers | Where-Object run -ne 'completed'))
    progress=($selected.sessionId -ceq $parent.id -and $desk.progressVisible -and !$desk.clipped -and
      $desk.phase -eq 'review' -and $desk.progress -like '*Pass 2 of 2*1 of 1 complete*')
    mode=($desk.mission -and $desk.chip -and $desk.cap -eq 50000)
  }
  $passed=($checks.Values -notcontains $false)
  [ordered]@{version=$version;passed=$passed;checks=$checks} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputPath -Encoding utf8
  if (!$passed) { throw 'Restored mission failed a check.' }
}
