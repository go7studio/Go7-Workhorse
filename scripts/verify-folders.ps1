# Stages real synthetic files on the installed Dev desk without starting a provider.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $OutputPath,
  [Parameter(Mandatory)][string] $Folder,
  [switch] $SparseFolder
)
$ErrorActionPreference = 'Stop'
if ((Test-Path -LiteralPath $OutputPath) -or (Test-Path -LiteralPath $Folder) -or (Split-Path $Folder -Leaf) -cne 'folder-final') {
  throw 'Choose a new report path and a new folder named folder-final.'
}
$exe = "$env:LOCALAPPDATA\Programs\Go7 Workhorse Dev\Go7 Workhorse.exe"
$record = Get-Content -Raw -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-bridge.json" | ConvertFrom-Json
if ($record.install -ne 'development' -or $record.url -notmatch '^http://127\.0\.0\.1:\d+$' -or !$record.token) {
  throw 'Expected a local Dev bridge.'
}
$listener = Get-NetTCPConnection -State Listen -LocalPort ([uri]$record.url).Port -LocalAddress '127.0.0.1'
$main = Get-Process -Id $listener.OwningProcess
if ($main.Path -ne $exe -or $main.MainWindowTitle -ne 'Workhorse DEV') { throw 'Wrong desk.' }
function Invoke-FolderCheck($Body) {
  $result = Invoke-RestMethod -Uri "$($record.url)/bots" -Method Post -ContentType 'application/json' -TimeoutSec 12 -MaximumRedirection 0 -Headers @{
    Authorization = "Bearer $($record.token)"
  } -Body ($Body | ConvertTo-Json -Compress)
  if (!$result.text) { throw 'No response from Dev.' }
  $reply = $result.text | ConvertFrom-Json
  if (!$reply.ok) { throw 'Dev refused the folder check.' }
  return $reply
}
function Read-FolderCheck {
  return Invoke-FolderCheck @{action='browser-add';name='probe';message='inspect'}
}
$old = Invoke-FolderCheck @{action='browser-add';name='probe';message='read'}
if ($old.pages.Count -or !$old.session -or (Invoke-FolderCheck @{action='browser-add';name='probe';message='stream'}).status -ne 'idle') {
  throw 'Start on an idle test chat with no open tabs.'
}
$before = Read-FolderCheck
if ($null -eq $before.attachmentChips -or $before.panel) { throw 'Expected the current Dev probe on a chat.' }
$root = (New-Item -ItemType Directory -Path $Folder).FullName
$paths = @('one\src','two\src','chosen.md','missing.txt','empty.md') | ForEach-Object { Join-Path $root $_ }
foreach ($path in $paths[0..1]) { $null = New-Item -ItemType Directory -Path $path -Force }
if ($SparseFolder) {
  # The directory scan stops at 512 entries. A sparse preview should still link the folder.
  1..640 | ForEach-Object {
    [IO.File]::WriteAllText((Join-Path $paths[0] ("empty café 試料 [{0:D4}].md" -f $_)), "")
  }
  $sub = [IO.Directory]::CreateDirectory([IO.Path]::Combine($paths[0], "level 1", "level 2", "level 3"))
  [IO.File]::WriteAllText((Join-Path $sub.FullName "beyond.md"), "Outside the scan budget")
  if ([IO.Directory]::GetFiles($paths[0]).Count -ne 640) { throw 'Unexpected input size.' }
} else {
  1..40 | ForEach-Object { Set-Content -LiteralPath (Join-Path $paths[0] "sample $($_).md") -Value 'Sample' }
}
Set-Content -LiteralPath $paths[2] -Value 'Explicit selection'
$null = New-Item -ItemType File -Path $paths[4]
$name = 'Desk check ' + [guid]::NewGuid().ToString('N').Substring(0,8)
$project = Invoke-FolderCheck @{action='create-project'; name=$name; folder=$root}
if (!$project.projectId -or $project.alreadyExists) { throw 'Expected a new check project.' }
$repeat = Invoke-FolderCheck @{action='create-project'; name=$name; folder=($root.Replace('\','/') + '/')}
if (!$repeat.alreadyExists -or $repeat.projectId -cne $project.projectId -or $repeat.folders.Count -ne 1) { throw 'Duplicate folder link.' }
foreach ($p in $paths) {
  $ref = Invoke-FolderCheck @{action='add-reference';bot=$project.projectId;name='file';chat=$p}
  if (!$ref.reference -or $ref.projectId -cne $project.projectId) { throw 'Reference mismatch.' }
}
$duplicate = Invoke-FolderCheck @{action='add-reference';bot=$project.projectId;name='file';chat=$paths[2].Replace('\','/')}
if (!$duplicate.already) { throw 'Duplicate reference was not recognized.' }
$new = Invoke-FolderCheck @{action='draft';name='verify-new';chat=$project.projectId;provider='grok';model='grok-4.7'}
Start-Sleep -Milliseconds 600
if (!$new.sessionId -or (Read-FolderCheck).session -cne $new.sessionId) { throw 'Unexpected chat.' }
$staged = Invoke-FolderCheck @{action='browser-add';name='probe';message='attach-check';chat=$new.sessionId}
$limit = [datetime]::UtcNow.AddSeconds(10)
do {
  Start-Sleep -Milliseconds 350
  $first = Read-FolderCheck
  if ($first.session -cne $new.sessionId) { throw 'Active chat changed.' }
} while (!$first.attachmentNotice -and [datetime]::UtcNow -lt $limit)
Start-Sleep -Milliseconds 1400
$null = Invoke-FolderCheck @{action='select-chat';name='fast';chat=$old.session}
Start-Sleep -Milliseconds 700
$away = Read-FolderCheck
if ($away.session -cne $old.session) { throw 'Could not return to the previous chat.' }
$null = Invoke-FolderCheck @{action='select-chat';name='fast';chat=$new.sessionId}
Start-Sleep -Milliseconds 1300
$back = Read-FolderCheck
$state = Get-Content -Raw -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-state.json" | ConvertFrom-Json -Depth 100
$saved = $state.sessions | Where-Object id -CEQ $new.sessionId
$stored = $state.projects | Where-Object id -CEQ $project.projectId
$report = [ordered]@{
  version = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion
  previewSourceFiles = [IO.Directory]::GetFiles($paths[0]).Count
  staged = $staged.staged
  projectFolders = $stored.folders.Count
  projectReferences = $stored.references.Count
  folderLabels = $first.folderLabelsDistinct
  folderChips = $first.folderChips
  allChips = $first.attachmentChips
  notice = $first.attachmentNotice
  dismissEnabled = $first.dismissNotice
  switchedClean = $away.folders -eq $before.folders -and $away.attachmentChips -eq $before.attachmentChips -and $away.draftLength -eq $before.draftLength
  restored = $back.session -ceq $new.sessionId -and $back.attachmentChips -eq 4 -and $back.folderChips -eq 2
  persisted = $saved.composerImages.Count
  linked = $saved.folders.Count
  chosen = $paths[2] -cin $saved.composerImages.sourcePath
  missingExcluded = $paths[3] -cnotin $saved.composerImages.sourcePath
  emptyLinked = $paths[4] -cin $saved.composerImages.sourcePath
  noSend = $saved.messages.Count -eq 0 -and $saved.status -eq 'idle'
}
$report | ConvertTo-Json | Set-Content -LiteralPath $OutputPath -Encoding utf8NoBOM
$expected = if ($SparseFolder) { 4 } else { 24 }
if ($report.staged -ne 5 -or $report.projectFolders -ne 1 -or $report.projectReferences -ne 5 -or
    $report.folderLabels -ne 2 -or $report.folderChips -ne 2 -or $report.allChips -ne 4 -or $report.persisted -ne $expected -or
    $report.linked -ne 2 -or ($report.Values -contains $false)) { throw 'Folder check failed. Inspect the output.' }
