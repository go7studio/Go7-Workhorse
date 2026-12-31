# Windows, PowerShell 7. Read only. The operator can close Dev during the observation.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $OutputPath,
  [ValidateRange(5,14400)][int] $Seconds = 120,
  [ValidateRange(2,600)][int] $IntervalSeconds = 10
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutputPath) { throw 'Choose a new output file.' }
$exe = "$env:LOCALAPPDATA\Programs\Go7 Workhorse Dev\Go7 Workhorse.exe"
$version = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion
$record = Get-Content -Raw -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-bridge.json" | ConvertFrom-Json
if ($record.install -ne 'development' -or $record.url -notmatch '^http://127\.0\.0\.1:\d+$') {
  throw 'Expected a local Dev bridge.'
}
$listener = Get-NetTCPConnection -State Listen -LocalPort ([uri]$record.url).Port -LocalAddress '127.0.0.1'
$main = Get-Process -Id $listener.OwningProcess
if ($main.Path -ne $exe -or $main.MainWindowTitle -ne 'Workhorse DEV') { throw 'Wrong desk.' }
$clock = [Diagnostics.Stopwatch]::StartNew()
$rows = [Collections.Generic.List[object]]::new()
$tracked = @{}
$ended = $null
$partial = 0

function Read-DeskTree {
  # Request ancestry and creation times only. Process arguments may contain secrets.
  $snapshot = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate
  $children = @{}
  $current = @{}
  foreach ($item in $snapshot) {
    $id = [int]$item.ProcessId
    $parent = [int]$item.ParentProcessId
    $current[$id] = $item
    if (!$children.ContainsKey($parent)) { $children[$parent] = [Collections.Generic.List[int]]::new() }
    $children[$parent].Add($id)
  }
  $queue = [Collections.Generic.Queue[int]]::new()
  if (!$tracked.Count -and !$rows.Count) {
    $root=$current[$main.Id]
    if (!$root -or $main.HasExited) { throw 'Dev exited before the first sample.' }
    $tracked[$main.Id] = $root.CreationDate
  }
  # Keep monitoring known children after an intermediate process exits.
  foreach ($id in @($tracked.Keys)) {
    if ($current[$id] -and $current[$id].CreationDate -eq $tracked[$id]) { $queue.Enqueue($id) }
    else { $tracked.Remove($id) }
  }
  while ($queue.Count) {
    $id = $queue.Dequeue()
    foreach ($child in $children[$id]) {
      if ($tracked.ContainsKey($child) -or !$current[$child].CreationDate -or
          $current[$child].CreationDate -lt $tracked[$id]) { continue }
      $tracked[$child] = $current[$child].CreationDate
      $queue.Enqueue($child)
    }
    try {
      $proc = Get-Process -Id $id -ErrorAction Stop
      if ([math]::Abs(($proc.StartTime - $tracked[$id]).TotalMilliseconds) -gt 1) { $script:partial++; continue }
      [ordered]@{
        id=$id; parent=[int]$current[$id].ParentProcessId; started=$proc.StartTime.ToUniversalTime().Ticks.ToString()
        name=$proc.Name; cpuSeconds=$proc.CPU; handles=$proc.HandleCount; threads=$proc.Threads.Count
        privateBytes=$proc.PrivateMemorySize64; residentBytes=$proc.WorkingSet64
      }
    } catch { $script:partial++ }
  }
}

try {
  do {
    $members = @(Read-DeskTree)
    if ($null -eq $ended -and $main.HasExited) { $ended=$clock.ElapsedMilliseconds }
    $rows.Add([ordered]@{ms=$clock.ElapsedMilliseconds; processes=$members})
    $remaining = $Seconds * 1000 - $clock.ElapsedMilliseconds
    if ($remaining -le 0) { break }
    Start-Sleep -Milliseconds ([math]::Min($remaining, $IntervalSeconds * 1000))
  } while ($true)
} finally {
  [ordered]@{
    version=$version; main=$main.Id; logicalProcessors=[Environment]::ProcessorCount
    exitObservedMs=$ended; missedReads=$partial; samples=$rows
  } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutputPath -Encoding utf8
}
