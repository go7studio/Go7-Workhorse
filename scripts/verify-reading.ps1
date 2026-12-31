# Exercise the installed Dev renderer through the authenticated local bridge.
# This creates one dedicated local history fixture and never sends a prompt.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $OutputPath,
  [Parameter(Mandatory)][string] $Folder,
  [string] $Resume = ''
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutputPath) { throw 'Choose a new output file.' }
if (!(Test-Path -LiteralPath $Folder -PathType Container) -or (Split-Path $Folder -Leaf) -cne 'reading-check' -or
    (Get-ChildItem -LiteralPath $Folder -Force)) { throw 'Use a dedicated, empty reading-check directory.' }
$exe = "$env:LOCALAPPDATA\Programs\Go7 Workhorse Dev\Go7 Workhorse.exe"
$record = Get-Content -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-bridge.json" -Raw | ConvertFrom-Json
if ($record.install -ne 'development' -or $record.url -notmatch '^http://127\.0\.0\.1:\d+$' -or !$record.token) {
  throw 'Expected a local development bridge.'
}
$listener = Get-NetTCPConnection -State Listen -LocalPort ([uri]$record.url).Port -LocalAddress '127.0.0.1'
$main = Get-Process -Id $listener.OwningProcess
if ($main.Path -ne $exe -or $main.MainWindowTitle -ne 'Workhorse DEV') { throw 'Wrong desk.' }
function Invoke-ReadingAction($Body) {
  $result = Invoke-RestMethod -Uri "$($record.url)/bots" -Method Post -ContentType 'application/json' -TimeoutSec 12 -MaximumRedirection 0 -Headers @{
    Authorization = "Bearer $($record.token)"
  } -Body ($Body | ConvertTo-Json -Compress)
  $reply = $result.text | ConvertFrom-Json
  if (!$reply.ok) { throw "Dev refused $($Body.action) $($Body.message)." }
  return $reply
}
function Read-ReadingView([string]$Command='inspect') {
  Invoke-ReadingAction @{action='browser-add';name='probe';message=$Command;chat=$chat}
}
function Select-ReadingChat([string]$Id) {
  $result = Invoke-ReadingAction @{action='select-chat';chat=$Id;name='fast'}
  if (!$result.ok) { throw 'Could not select chat.' }
}
$chat=''
$initial=Read-ReadingView 'read'
if ($initial.pages.Count -or !$initial.session -or (Read-ReadingView 'stream').status -ne 'idle') {
  throw 'Start with an idle chat and no workspace pages.'
}
$steps=[Collections.Generic.List[object]]::new()
$clock=[Diagnostics.Stopwatch]::StartNew()
$passed=$false
function Wait-ReadingCheck([string]$Action,[scriptblock]$Check) {
  $begin=$clock.Elapsed.TotalMilliseconds
  if ($Action -notin @('setup','restored','draft-restored')) { $null=Read-ReadingView $Action }
  do {
    Start-Sleep -Milliseconds 120
    $view=Read-ReadingView
    if ($view.session -cne $chat) { throw 'The selected chat changed.' }
    $ok=[bool](& $Check $view)
  } while (!$ok -and $clock.Elapsed.TotalMilliseconds-$begin -lt 6000)
  $steps.Add([ordered]@{
    action=$Action; ok=$ok; ms=[math]::Round($clock.Elapsed.TotalMilliseconds-$begin,1)
    mounted=$view.turns; first=$view.visibleIndex; offset=$view.offset; mode=$view.search; count=$view.results
    hit=$view.hit; nested=$view.nestedHit; jump=$view.jump; following=$view.following; context=$view.context
    draft=$view.draftLength; selection=$view.selection
  })
  if (!$ok) { throw "Unconfirmed reading action $Action." }
  return $view
}
try {
  $null=Read-ReadingView 'record'
  if ($Resume) {
    $chat=$Resume
    Select-ReadingChat $chat
  } else {
    $name='Desk check ' + [guid]::NewGuid().ToString('N').Substring(0,8)
    $project=Invoke-ReadingAction @{action='create-project';name=$name;folder=(Resolve-Path -LiteralPath $Folder).Path}
    if (!$project.projectId -or $project.alreadyExists) { throw 'Expected a new project.' }
    $new=Invoke-ReadingAction @{action='draft';name='verify-new';chat=$project.projectId;provider='grok';model='grok-4.7'}
    $chat=$new.sessionId
    if (!$chat -or (Read-ReadingView 'stream').count) { throw 'Expected an empty chat.' }
    $null=Read-ReadingView 'history-seed'
  }
  $null=Wait-ReadingCheck setup {param($v) $v.turns -gt 0 -and $v.turns -le 80}
  $null=Wait-ReadingCheck history-home {param($v) $v.jump -and $v.visibleIndex -eq 0}
  $null=Wait-ReadingCheck history-search {param($v) $v.search -eq 'worker' -and $v.results -ge 1}
  $opened=Wait-ReadingCheck history-open {param($v) $v.hit -and $v.nestedHit -and $v.jump}
  Start-Sleep -Milliseconds 500
  $before=Read-ReadingView
  Select-ReadingChat $initial.session
  Start-Sleep -Milliseconds 450
  if ((Read-ReadingView).session -cne $initial.session) { throw 'Could not leave reading fixture.' }
  Select-ReadingChat $chat
  $null=Wait-ReadingCheck restored {param($v) $v.jump -and $v.visibleIndex -eq $before.visibleIndex -and [math]::Abs($v.offset-$before.offset) -le 4}
  $null=Wait-ReadingCheck history-latest {param($v) !$v.jump -and $v.following -and $v.visibleIndex -gt $opened.visibleIndex}
  $null=Wait-ReadingCheck history-draft {param($v) $v.draftLength -eq 21}
  $null=Wait-ReadingCheck history-select {param($v) ($v.selection -join ',') -eq '6,11,backward'}
  Select-ReadingChat $initial.session
  Start-Sleep -Milliseconds 250
  Select-ReadingChat $chat
  $null=Wait-ReadingCheck draft-restored {param($v) $v.draftLength -eq 21 -and ($v.selection -join ',') -eq '6,11,backward'}
  $null=Wait-ReadingCheck history-clear {param($v) $v.draftLength -eq 0}
  $null=Wait-ReadingCheck setup-show {param($v) $v.context -eq 'next'}
  $null=Wait-ReadingCheck window-256 {param($v) $v.context -eq 'next' -and $v.contextPick -match '256'}
  $null=Wait-ReadingCheck window-500 {param($v) $v.context -eq 'next' -and $v.contextPick -match '500'}
  $null=Wait-ReadingCheck setup-hide {param($v) !$v.context}
  $passed=$true
} finally {
  [ordered]@{passed=$passed;chat=$chat;steps=$steps;elapsedMs=$clock.ElapsedMilliseconds} |
    ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $OutputPath -Encoding utf8
  if ($chat -and (Read-ReadingView).session -ceq $chat) {
    $null=Read-ReadingView 'setup-hide'
    Select-ReadingChat $initial.session
  }
}
