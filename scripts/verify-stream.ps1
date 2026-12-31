# A real, billable call on the installed Dev desk. Use a dedicated empty directory.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $OutputPath,
  [Parameter(Mandatory)][string] $Folder,
  [Parameter(Mandatory)][string] $Model,
  [string] $Bot = '',
  [switch] $ReadTool,
  [switch] $Mission,
  [ValidateNotNullOrEmpty()][string] $RestoreMission,
  [switch] $RevealWork,
  [switch] $Steer,
  [switch] $Capture,
  [ValidateRange(20,600)][int] $TimeoutSeconds = 300
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutputPath) { throw 'Choose a new output file.' }
if (!(Test-Path -LiteralPath $Folder -PathType Container) -or (Get-ChildItem -LiteralPath $Folder -Force)) {
  throw 'Use an empty test directory.'
}
if (!$Bot -and $Model -ne 'grok-4.7') { throw 'Name the connected custom bot.' }
if ($Steer -and ($Mission -or $RestoreMission -or $Bot -or $ReadTool)) { throw 'Steer needs the Grok text check.' }
if ($Mission -and $RestoreMission) { throw "Choose one mission operation." }
if (($Mission -or $RestoreMission) -and ($ReadTool -or $RevealWork -or $Bot -or $Model -ne 'grok-4.7')) { throw 'Mission requires Grok 4.7 and no other test.' }
$exe = "$env:LOCALAPPDATA\Programs\Go7 Workhorse Dev\Go7 Workhorse.exe"
$version = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion
$record = Get-Content -Raw -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-bridge.json" | ConvertFrom-Json
if ($record.install -ne 'development' -or $record.url -notmatch '^http://127\.0\.0\.1:\d+$' -or !$record.token) {
  throw 'Expected a local Dev bridge.'
}
$listener = Get-NetTCPConnection -State Listen -LocalPort ([uri]$record.url).Port -LocalAddress '127.0.0.1'
$main = Get-Process -Id $listener.OwningProcess
if ($main.Path -ne $exe -or $main.MainWindowTitle -ne 'Workhorse DEV') { throw 'Wrong desk.' }
function Invoke-StreamCheck($Body) {
  $result = Invoke-RestMethod -Uri "$($record.url)/bots" -Method Post -ContentType 'application/json' -TimeoutSec 12 -MaximumRedirection 0 -Headers @{
    Authorization = "Bearer $($record.token)"
  } -Body ($Body | ConvertTo-Json -Compress)
  $reply = $result.text | ConvertFrom-Json
  if (!$reply.ok) { throw 'Dev refused the stream check.' }
  return $reply
}
function Get-StreamSample {
  return Invoke-StreamCheck @{action='browser-add'; name='probe'; message='stream'}
}
$old = Invoke-StreamCheck @{action='browser-add';name='probe';message='read'}
if ($old.pages.Count -or !$old.session -or (Get-StreamSample).status -ne 'idle') { throw 'Start on an idle, empty pane.' }
if ($RestoreMission) {
  . (Join-Path $PSScriptRoot 'verify-mission.ps1')
  Test-MissionRestore $RestoreMission
  return
}
$provider = if ($Bot) { 'custom' } else { 'grok' }
$name = 'Desk check ' + [guid]::NewGuid().ToString('N').Substring(0,8)
$project = Invoke-StreamCheck @{action='create-project'; name=$name; folder=(Resolve-Path -LiteralPath $Folder).Path}
if (!$project.projectId -or $project.alreadyExists) { throw 'Expected a new project.' }
$new = Invoke-StreamCheck @{action='draft';name='verify-new';chat=$project.projectId;provider=$provider;model=$Model;description=$Bot}
$check = Get-StreamSample
if ($check.session -cne $new.sessionId -or $check.model -cne $Model -or $check.count -ne 0) { throw 'Check chat mismatch.' }
if ($Mission) {
  . (Join-Path $PSScriptRoot 'verify-mission.ps1')
  Invoke-MissionCheck -ParentId $new.sessionId
  return
}
$prompt = 'Text only. Do not use tools, files, the network or other agents. A bakery makes 18 loaves per tray, bakes 17 trays, and sets aside 24 loaves. Divide the rest among 6 shops. State the number per shop first. Then write 12 distinct, numbered, one-sentence tips for keeping bread fresh, 10 to 15 words per tip. End with BREAD-CHECK.'
$proof = $null
$checks = $null
if ($ReadTool) {
  $value = [guid]::NewGuid().ToString("N")
  $path = Join-Path $Folder 'proof.txt'
  [IO.File]::WriteAllText($path, $value)
  $prompt = 'Use the file reading tool to read only proof.txt in this project. Reply with its exact contents and then BREAD-CHECK. Do not use other files, write anything, use a network tool, or delegate.'
}
$rows = [Collections.Generic.List[object]]::new()
$timer = [Diagnostics.Stopwatch]::StartNew()
$ended = $null
$started = $false
$revealed = $false
$redirect = $null
$lastPaint = -21000
try {
  if ($Capture) {
    $null = Invoke-StreamCheck @{action='browser-add';name='probe';message='record'}
    $lastPaint = $timer.ElapsedMilliseconds
  }
  $first = if ($Steer) {
    'Text only. No tools or delegation. Give a numbered list of 18 different single-sentence tips about growing herbs. End with HERB-CHECK.'
  } else { $prompt }
  if (!$Steer) {
    $sent = Invoke-StreamCheck @{action='draft';name='enter';chat=$new.sessionId;message=$first}
    if (!$sent.enter -or $sent.sessionId -cne $new.sessionId) { throw 'Composer was not submitted.' }
  } else {
    $initial = Invoke-RestMethod -Uri "$($record.url)/ask" -Method Post -ContentType 'application/json' -TimeoutSec 12 -MaximumRedirection 0 -Headers @{
      Authorization="Bearer $($record.token)"
    } -Body (@{toSessionId=$new.sessionId;message=$first;deliver='send'} | ConvertTo-Json -Compress)
    $sent=$initial.text | ConvertFrom-Json
    if (!$sent.ok -or $sent.sessionId -cne $new.sessionId) { throw 'Initial turn refused.' }
    $redirect=[ordered]@{accepted=$false;live=$false}
    do {
      Start-Sleep -Milliseconds 180
      $pre=Get-StreamSample
      if ($pre.session -cne $new.sessionId -or $pre.status -eq 'needs-input') { throw 'Steer target changed or needs input.' }
      if ($pre.status -eq 'running' -and $pre.live -and $pre.stop -and ($pre.thoughts -or $pre.streamed)) {
        $redirect.live=$true
        break
      }
    } while ($timer.Elapsed.TotalSeconds -lt [math]::Min($TimeoutSeconds,60) -and !($pre.status -eq 'idle' -and $pre.count))
    if (!$redirect.live) { throw 'No suitable live first turn. No redirect sent.' }
    $redirect.sentMs=$timer.ElapsedMilliseconds
    $body=@{toSessionId=$new.sessionId;message=$prompt;steer=$true}
    $ack=Invoke-RestMethod -Uri "$($record.url)/ask" -Method Post -ContentType 'application/json' -TimeoutSec 12 -MaximumRedirection 0 -Headers @{
      Authorization="Bearer $($record.token)"
    } -Body ($body | ConvertTo-Json -Compress)
    $receipt=$ack.text|ConvertFrom-Json
    $redirect.accepted=($receipt.ok -and $receipt.sessionId -ceq $new.sessionId)
    if (!$redirect.accepted) { throw 'The live chat refused Steer.' }
  }
  do {
    if ($Capture -and $timer.ElapsedMilliseconds - $lastPaint -gt 20100) {
      try { $null = Invoke-StreamCheck @{action='browser-add';name='probe';message='record'} } catch { Write-Warning 'Capture interrupted. Continue sampling the desk.'; $Capture=$false }
      $lastPaint=$timer.ElapsedMilliseconds
    }
    $state = Get-StreamSample
    if ($state.session -cne $new.sessionId -or $state.model -cne $Model) { throw 'Chat changed during check.' }
    $row = $state | Select-Object -Property * -ExcludeProperty session
    $row | Add-Member -NotePropertyName ms -NotePropertyValue $timer.ElapsedMilliseconds
    $rows.Add($row)
    if ($RevealWork -and !$revealed -and $state.status -eq 'running' -and $state.thoughts -gt 0) {
      $opened = Invoke-StreamCheck @{action='select-chat';name='worked';chat=$new.sessionId}
      if ($opened.sessionId -cne $new.sessionId) { throw 'Unexpected work disclosure.' }
      $revealed = $true
    }
    if ($state.status -eq 'running' -or $state.count -gt 0) { $started = $true }
    if ($state.status -eq 'needs-input') { throw 'Review the pending request. No approval was granted.' }
    if ($state.status -ne 'running' -and $started -and $null -eq $ended) { $ended=$row.ms }
    if ($null -ne $ended -and $row.ms - $ended -ge 6000) { break }
    if (!$started -and $timer.ElapsedMilliseconds -gt 10000) { throw 'No turn started.' }
    Start-Sleep -Milliseconds $(if ($timer.Elapsed.TotalSeconds -gt 25 -and !$state.streamed) { 1200 } else { 160 })
  } while ($timer.Elapsed.TotalSeconds -lt $TimeoutSeconds)
  if ($null -eq $ended -or $state.status -ne 'idle') { throw 'Check the test chat. It did not settle.' }
  if (!$state.complete) { throw 'Final marker missing.' }
  $headers = @{ Authorization = "Bearer $($record.token)" }
  $raw = Invoke-RestMethod -Uri "$($record.url)/link/chat/$($new.sessionId)" -Headers $headers -TimeoutSec 8 -MaximumRedirection 0
  $chat = ($raw.text | ConvertFrom-Json).sessions | Where-Object id -CEQ $new.sessionId
  $answer = @($chat.messages | Where-Object { $_.role -eq 'assistant' -and !$_.kind })[-1].text
  $after = @($rows | Where-Object ms -GE $ended)
  $checks = [ordered]@{
    model=($chat.model -ceq $Model -and $chat.provider -ceq $provider)
    liveAnswerSamples=@($rows | Where-Object { $_.live -and $_.answer }).Count
    staleThinking=@($rows | Where-Object { $_.answer -and $_.thinking }).Count
    openThoughtSamples=@($rows | Where-Object { $_.live -and $_.openThoughts }).Count
    overlaps=@($rows | Where-Object overlap).Count
    lateChanges=@($after | Where-Object { $_.thoughts -ne $after[0].thoughts -or $_.streamed -ne $after[0].streamed }).Count
    terminal=(!$state.live -and !$state.stop -and !$state.working -and !$state.thinking -and $state.settled)
    cooldown=($rows[$rows.Count - 1].ms - $ended -ge 6000)
    expected=if ($ReadTool) { $answer.Contains($value) } else { $answer -match '\b47\b' }
  }
  if ($Steer) {
    $redirect.exactlyOnce=(@($chat.messages | Where-Object { $_.role -eq 'user' -and $_.text -ceq $prompt }).Count -eq 1)
    $redirect.cleanAnswer=($answer -match '^\s*[*_# ]*47\b' -and $answer.Contains('BREAD-CHECK') -and !$answer.Contains('HERB-CHECK'))
    if (!$redirect.exactlyOnce -or !$redirect.cleanAnswer) { throw 'Duplicate or incorrect replacement turn.' }
  }
  if ($ReadTool) {
    $opened = Invoke-StreamCheck @{action='select-chat';name='worked';chat=$new.sessionId}
    $shown = Get-StreamSample
    $proof = [ordered]@{
      separated=($answer -notmatch ('[.!?]' + [regex]::Escape($value)))
      answerMatches=$answer.Contains($value); unchanged=([IO.File]::ReadAllText($path) -ceq $value)
      toolCount=$shown.tools; rendered=$shown.renderedTools; finished=$shown.finishedTools
      selected=($opened.sessionId -ceq $new.sessionId -and $shown.session -ceq $new.sessionId)
    }
    if (!$proof.separated -or !$proof.answerMatches -or !$proof.unchanged -or !$proof.selected -or !$proof.toolCount -or
        !$proof.rendered -or $proof.finished -ne $proof.toolCount) { throw 'Tool read or disclosure failed.' }
  }
  if (!$checks.expected -or !$checks.model -or !$checks.terminal -or !$checks.cooldown -or
      $checks.staleThinking -or $checks.overlaps -or $checks.lateChanges) {
    throw 'Stream or content checks failed. Review the counters.'
  }
  if ($RevealWork -and !$checks.openThoughtSamples) { Write-Warning 'No expanded live thought sampled. Disclosure check is inconclusive.' }
  if (!$checks.liveAnswerSamples) { Write-Warning 'No streaming answer frame sampled. Live display check is inconclusive.' }
} finally {
  [ordered]@{version=$version;model=$Model;endedMs=$ended;proof=$proof;redirect=$redirect;checks=$checks;samples=$rows} |
    ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutputPath -Encoding utf8
}
