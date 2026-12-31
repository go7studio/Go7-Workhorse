# Windows only. Run against the installed Dev desk with an empty pane.
# The report contains counters and timings, never chat identifiers or text.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $OutputPath,
  [ValidateRange(1,100)][int] $Cycles = 5,
  [ValidateRange(3,32)][int] $Tabs = 12,
  [ValidateRange(0,120)][int] $CoolDownSeconds = 5,
  [switch] $Hardware,
  [switch] $Settings,
  [switch] $WaitForContent,
  [switch] $Workspace,
  [string] $OtherChat = ""
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutputPath) { throw 'Choose a new output file.' }
$exe = "$env:LOCALAPPDATA\Programs\Go7 Workhorse Dev\Go7 Workhorse.exe"
$version = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion
$record = Get-Content -Raw -LiteralPath "$env:APPDATA\Go7 Workhorse Dev\workhorse-bridge.json" | ConvertFrom-Json
if ($record.install -ne 'development' -or $record.url -notmatch '^http://127\.0\.0\.1:\d+$' -or !$record.token) {
  throw 'Expected a local Dev bridge.'
}
$listener = Get-NetTCPConnection -State Listen -LocalPort ([uri]$record.url).Port -LocalAddress '127.0.0.1'
$main = Get-Process -Id $listener.OwningProcess
if ($main.Path -ne $exe -or $main.MainWindowTitle -ne 'Workhorse DEV') { throw 'Wrong desk.' }
$clock = [Diagnostics.Stopwatch]::StartNew()
$window = Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);' -Name "WindowState" -Namespace "WorkhorseCheck" -PassThru
$samples = [Collections.Generic.List[object]]::new()
$steps = [Collections.Generic.List[object]]::new()
$owned = [Collections.Generic.List[string]]::new()

function Invoke-DeskAction($Body) {
  $result = Invoke-RestMethod -Uri "$($record.url)/bots" -Method Post -ContentType 'application/json' -TimeoutSec 8 -MaximumRedirection 0 -Headers @{
    Authorization = "Bearer $($record.token)"
  } -Body ($Body | ConvertTo-Json -Compress)
  $reply = $result.text | ConvertFrom-Json
  if (!$reply.ok) { throw "Dev refused action. $($reply.reason)" }
  return $reply
}
function Read-TabState([string] $Command = 'read') {
  return Invoke-DeskAction @{ action='browser-add'; name='probe'; message=$Command }
}
function Add-ResourceSample($Phase) {
  $procs = @(Get-Process -Name 'Go7 Workhorse' | Where-Object Path -eq $exe)
  if ($main.HasExited) { throw 'Dev restarted.' }
  $rows = foreach ($proc in $procs) {
    [ordered]@{
      pid=$proc.Id; started=$proc.StartTime.ToUniversalTime().Ticks.ToString()
      cpuMs=[math]::Round($proc.CPU * 1000, 2); handles=$proc.HandleCount
      threads=$proc.Threads.Count; privateBytes=$proc.PrivateMemorySize64; workingSet=$proc.WorkingSet64
    }
  }
  $sample = [ordered]@{
    phase=$Phase; ms=$clock.ElapsedMilliseconds; cycle=$cycle
    minimized=$window::IsIconic($main.MainWindowHandle); processes=@($rows)
  }
  if ($Hardware) {
    # Windows engine percentages are independent. A sum can exceed 100.
    $pidFilter = ($procs.Id | ForEach-Object { "ProcessId=$_" }) -join ' OR '
    $info = @(Get-CimInstance Win32_Process -Filter $pidFilter -Property ProcessId,ReadTransferCount,WriteTransferCount)
    $sample.readBytes = ($info | Measure-Object ReadTransferCount -Sum).Sum
    $sample.writeBytes = ($info | Measure-Object WriteTransferCount -Sum).Sum
    $engines = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -match '^pid_(\d+)_' -and [int]$Matches[1] -in $procs.Id })
    # Report video memory separately. Shared GPU memory may already be in the working set.
    $gpuMemory = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -match '^pid_(\d+)_' -and [int]$Matches[1] -in $procs.Id })
    $sample.gpuDedicatedBytes = ($gpuMemory | Measure-Object DedicatedUsage -Sum).Sum
    $sample.gpuSharedBytes = ($gpuMemory | Measure-Object SharedUsage -Sum).Sum
    $sample.gpuEngineCount = $engines.Count
    $sample.busiestGpuEnginePct = ($engines | Measure-Object UtilizationPercentage -Maximum).Maximum
  }
  $samples.Add($sample)
}
function Test-TabChange($Command, $ExpectedIndex) {
  $start = $clock.Elapsed.TotalMilliseconds
  $state = Read-TabState $Command
  $commit = $state.commitMs
  $elapsed = $clock.Elapsed.TotalMilliseconds - $start
  if ($state.session -ne $initial.session) { throw 'Chat changed during check.' }
  if ($Command -eq 'open') { $owned.Add($state.activeId) }
  if ($Command.StartsWith('close ')) { [void]$owned.Remove($Command.Substring(6)) }
  # The last pane animates out. Bound the wait and report it separately.
  while ($state.rendered -ne $owned.Count -and $clock.Elapsed.TotalMilliseconds - $start -lt 2500) {
    Start-Sleep -Milliseconds 80
    $state = Read-TabState
  }
  # The expanded Workshop rail owns an Add control even when the last page closes.
  $expectedAdd = if ($owned.Count) { 1 } else { $initial.addControls }
  $steps.Add([ordered]@{
    action=$Command.Split(' ')[0]; cycle=$cycle; count=$owned.Count; nodes=$state.nodes
    addControls=$state.addControls; closeControls=$state.closeControls
    roundTripMs=[math]::Round($elapsed,2); settledMs=[math]::Round($clock.Elapsed.TotalMilliseconds-$start,2)
    commitMs=[math]::Round($commit,2); listeners=$state.listeners
    heapBytes=$state.heapBytes; dpr=$state.dpr; width=$state.width; height=$state.height
    visibility=$state.visibility; focused=$state.focused; nativeHidden=$state.nativeHidden
    viewportWidth=$state.viewportWidth; activeWidth=$state.activeWidth; activeVisible=$state.activeVisible
  })
  if (($state.pages -join ',') -ne ($owned -join ',') -or $state.rendered -ne $owned.Count -or
      $state.closeControls -ne $owned.Count -or $state.listeners -ne $initial.listeners -or
      $state.selected.Count -ne [int]($owned.Count -gt 0) -or $state.addControls -ne $expectedAdd -or
      $state.addressVisible -ne ($owned.Count -gt 0) -or $state.headerPressed -ne ($owned.Count -gt 0) -or
      !$state.protectedKeys) { throw "Tab state and DOM disagree after $Command." }
  if ($owned.Count -and ($state.selected[0] -ne $ExpectedIndex -or $state.activeId -ne $owned[$ExpectedIndex])) {
    throw "Unexpected active tab after $Command."
  }
}
function Test-WorkspaceStep([string] $Command, [scriptblock] $Ready) {
  $start = $clock.Elapsed.TotalMilliseconds
  $view = Read-TabState $Command
  $commit = $view.commitMs
  while (!(& $Ready $view) -and $clock.Elapsed.TotalMilliseconds - $start -lt 4000) {
    Start-Sleep -Milliseconds 100
    $view = Read-TabState
  }
  $steps.Add([ordered]@{
    action=$Command.Split(' ')[0]; cycle=$cycle; count=$view.pages.Count
    commitMs=[math]::Round($commit,2); settledMs=[math]::Round($clock.Elapsed.TotalMilliseconds-$start,2)
    hidden=$view.hidden; headerPressed=$view.headerPressed; activeVisible=$view.activeVisible
    paneWidth=$view.paneWidth; preferredWidth=$view.preferredWidth; uniqueLabels=$view.uniqueLabels
    menuVisible=$view.menuVisible; menuRows=$view.menuRows; menuSelection=$view.menuSelection
    menuFocused=$view.menuFocused; tabStops=$view.tabStops; canUndo=$view.canUndo
    addSize=$view.addSize; closeSize=$view.closeSize; listSize=$view.listSize
  })
  if ($view.session -cne $initial.session -or $view.listeners -ne $initial.listeners -or !(& $Ready $view)) {
    throw "Workspace check failed for $Command."
  }
  return $view
}

function Test-Workspace {
  for ($i=0; $i -lt $Tabs; $i++) { Test-TabChange open $i }
  $before = Test-WorkspaceStep read { param($v)
    $v.activeVisible -and $v.uniqueLabels -eq $Tabs -and $v.tabStops -eq 1 -and
      $v.closeSize -ge 28 -and $v.addSize -ge 28 -and $v.listSize -ge 28
  }
  $null = Test-WorkspaceStep overflow { param($v)
    $v.menuVisible -and $v.menuRows -eq $Tabs -and $v.menuSelection -eq $Tabs-1 -and $v.menuFocused
  }
  $null = Test-WorkspaceStep dismiss { param($v) !$v.menuVisible }
  $active = $owned[-1]
  $restore = if ($null -eq $before.preferredWidth) { 'auto' } else { $before.preferredWidth }
  # 360 is the minimum. Every supported window can show it, including a narrow one.
  try {
    $null = Test-WorkspaceStep 'width 360' { param($v)
      $v.preferredWidth -eq 360 -and [math]::Abs($v.paneWidth - 360) -le 1 -and $v.activeVisible
    }
    $null = Test-WorkspaceStep hide { param($v)
      $v.hidden -and !$v.headerPressed -and !$v.addressVisible -and !$v.paneWidth -and
        $v.activeId -ceq $active -and ($v.pages -join ',') -ceq ($owned -join ',')
    }
    $null = Test-WorkspaceStep show { param($v)
      !$v.hidden -and $v.headerPressed -and $v.activeVisible -and $v.addressVisible -and
        [math]::Abs($v.paneWidth - 360) -le 1 -and $v.activeId -ceq $active -and
        ($v.pages -join ',') -ceq ($owned -join ',')
    }
  } finally {
    $view = Read-TabState
    if ($view.session -ceq $initial.session -and ($view.pages -join ',') -ceq ($owned -join ',')) {
      if ($view.hidden) { $null = Read-TabState show }
      $null = Test-WorkspaceStep "width $restore" { param($v)
        $v.preferredWidth -eq $before.preferredWidth -and $v.activeVisible
      }
    }
  }
  Test-TabChange "close $active" ($owned.Count-2)
  $restored = Test-WorkspaceStep undo { param($v)
    !$v.canUndo -and $v.activeId -ceq $active -and $v.activeVisible -and $v.pages.Count -eq $Tabs
  }
  $owned.Add($active)
  if (($restored.pages -join ',') -cne ($owned -join ',')) { throw 'Tab order changed on Undo.' }
  $null = Test-WorkspaceStep 'close-all' { param($v)
    !$v.rendered -and !$v.pages.Count -and !$v.headerPressed -and !$v.canUndo
  }
  $owned.Clear()
}

function Select-TestChat($Chat) {
  $start = $clock.Elapsed.TotalMilliseconds
  $reply = Invoke-DeskAction @{ action='select-chat'; chat=$Chat; name='fast' }
  $state = Read-TabState
  if ($state.session -ne $reply.sessionId -or $null -eq $reply.samples[0].gap) { throw 'Chat did not render.' }
  if ($reply.sessionId -cne $Chat) { throw 'The selected chat is not the requested ID.' }
  $steps.Add([ordered]@{
    action='switch'; cycle=$cycle; count=$state.pages.Count; gap=$reply.samples[0].gap
    landed=$reply.settled; roundTripMs=[math]::Round($clock.Elapsed.TotalMilliseconds-$start,2)
  })
  return $state
}

$initial = Read-TabState
if ($initial.addControls -notin @(0,1) -or ($initial.addControls -and !$initial.host)) { throw 'Unexpected starting Add control.' }
if ($initial.pages.Count -or $initial.rendered -or !$initial.session) { throw 'Select an idle chat with no tabs open.' }
if ($OtherChat) {
  $reply = Invoke-RestMethod -Uri "$($record.url)/link/chats" -TimeoutSec 8 -MaximumRedirection 0 -Headers @{
    Authorization = "Bearer $($record.token)"
  }
  $idle = @(($reply.text | ConvertFrom-Json).sessions | Where-Object { !$_.archivedAt -and $_.status -eq 'idle' })
  if ($OtherChat -ceq $initial.session -or $OtherChat -cnotin $idle.id -or $initial.session -cnotin $idle.id) {
    throw 'Choose two distinct idle, unarchived chat IDs.'
  }
}
$cycle = 0
$passed = $false
$switched = $false
try {
  Add-ResourceSample idle
  for ($cycle=1; $cycle -le $Cycles; $cycle++) {
    for ($i=0; $i -lt $Tabs; $i++) { Test-TabChange open $i }
    # Check visibility after the opening animation and column resize, separately from commit time.
    $deadline = $clock.ElapsedMilliseconds + 2500
    do {
      Start-Sleep -Milliseconds 100
      $full = Read-TabState
    } until (($full.viewportWidth -gt 120 -and $full.activeVisible -and $full.activeWidth -ge 76) -or $clock.ElapsedMilliseconds -gt $deadline)
    if (!$full.activeVisible -or $full.activeWidth -lt 76) { throw 'Selected tab is clipped or squeezed.' }
    Add-ResourceSample full
    Test-TabChange "select $($owned[0])" 0
    Test-TabChange "close $($owned[1])" 0
    Test-TabChange "close $($owned[0])" 0
    Test-TabChange "select $($owned[-1])" ($owned.Count-1)
    while ($owned.Count) { Test-TabChange "close $($owned[-1])" ($owned.Count-2) }
    Add-ResourceSample closed
  }
  if ($Workspace) {
    $cycle = $Cycles
    Test-Workspace
    Add-ResourceSample workspace
  }
  if ($OtherChat) {
    $cycle = $Cycles
    for ($i=0; $i -lt 3; $i++) { Test-TabChange open $i }
    $switched = $true
    $other = Select-TestChat $OtherChat
    if ($other.session -eq $initial.session) { throw 'Choose a different chat.' }
    if ($other.pages.Count) { throw "Chat switch left $($other.pages.Count) start tabs behind." }
    $back = Select-TestChat $initial.session
    $switched = $false
    if ($back.session -cne $initial.session -or $back.activeId -cne $owned[-1] -or
        ($back.pages -join ',') -cne ($owned -join ',')) { throw 'Chat tab order or selection did not survive.' }
    $null = Read-TabState 'close-all'
    $owned.Clear()
    if ((Read-TabState).pages.Count) { throw 'Restored tabs did not close.' }
  }
  if ($Settings) {
    $sections=@('profile','llms','skills','workshop','bot-knowledge','routing','learning','usage','watch')
    try {
      foreach ($section in $sections) {
        $begin=$clock.Elapsed.TotalMilliseconds
        $null=Invoke-DeskAction @{action='open-settings';name=$section}
        do {
          Start-Sleep -Milliseconds 100
          $view=Invoke-DeskAction @{action='browser-add';name='probe';message='inspect'}
          if ($view.session -cne $initial.session) { throw 'Chat changed during Settings verification.' }
          $correct=($view.section -ceq $section -and $view.selected -eq $sections.IndexOf($section) -and
            $view.tabs -eq $sections.Count -and $view.content -gt 0 -and $view.back)
        } while (!$correct -and $clock.Elapsed.TotalMilliseconds - $begin -lt 2500)
        $panelMs=[math]::Round($clock.Elapsed.TotalMilliseconds-$begin,2)
        if ($correct -and $WaitForContent -and $section -in @('skills','usage','watch')) {
          do {
            $correct=switch ($section) {
              'skills' { $view.skillScan -ceq 'ready' -and $view.skillRows -gt 0 }
              'usage' { $view.usageCards -gt 0 -and $view.usageValues -eq $view.usageCards }
              'watch' { $view.runtimePanel }
            }
            if ($correct -or $view.skillScan -eq 'failed') { break }
            Start-Sleep -Milliseconds 250
            $view=Invoke-DeskAction @{action='browser-add';name='probe';message='inspect'}
            if ($view.session -cne $initial.session -or $view.section -cne $section) { throw 'Selection changed while reading.' }
          } while ($clock.Elapsed.TotalMilliseconds-$begin -lt 35000)
        }
        $steps.Add([ordered]@{
          panelMs=$panelMs; scan=$view.skillScan; skillRows=$view.skillRows; usageCards=$view.usageCards
          usageFacts=$view.usageFacts; runtimePanel=$view.runtimePanel; runtimeRows=$view.runtimeRows
          action='settings'; section=$section; selected=$view.selected; content=$view.content; back=$view.back
          settledMs=[math]::Round($clock.Elapsed.TotalMilliseconds-$begin,2)
        })
        if (!$correct) { throw "Settings content or selection mismatch for $section." }
        if ($WaitForContent -and $section -eq 'usage') {
          foreach ($command in 'usage-detail','usage-overview') {
            $null=Invoke-DeskAction @{action='browser-add';name='probe';message=$command;chat=$initial.session}
            $screen=Invoke-DeskAction @{action='browser-add';name='probe';message='inspect'}
            $steps.Add([ordered]@{action=$command; usageCards=$screen.usageCards; usageValues=$screen.usageValues; usageFacts=$screen.usageFacts})
            if ($screen.section -ne 'usage' -or $screen.session -cne $initial.session -or !$screen.back -or
                ($command -eq 'usage-detail' -and ($screen.usageFacts -ne 5 -or $screen.usageCards)) -or
                ($command -eq 'usage-overview' -and ($screen.usageValues -ne $view.usageCards -or $screen.usageFacts))) {
              throw 'Unexpected Usage detail or overview.'
            }
          }
        }
      }
      $rejected=$false
      try { $null=Invoke-DeskAction @{action='open-settings';name='invalid-section'} }
      catch {
        if ($_.Exception.Response.StatusCode.value__ -ne 400) { throw }
        $rejected=$true
      }
      if (!$rejected) { throw 'Unknown Settings section accepted.' }
    } finally {
      $current=Invoke-DeskAction @{action='browser-add';name='probe';message='inspect'}
      if ($current.session -ceq $initial.session) {
        $null=Select-TestChat $initial.session
        $view=Invoke-DeskAction @{action='browser-add';name='probe';message='inspect'}
        if ($view.panel -or $view.tabs -or $view.session -cne $initial.session) { throw 'Settings did not close.' }
      }
    }
  }
  if ($CoolDownSeconds) { Start-Sleep -Seconds $CoolDownSeconds }
  Add-ResourceSample cooldown
  $passed = $true
} finally {
  try {
    if ($owned.Count -or $switched) {
      $remaining = Read-TabState
      if ($switched -and $remaining.session -ceq $OtherChat) { $remaining = Select-TestChat $initial.session }
      if ($remaining.session -ceq $initial.session) {
        foreach ($id in $owned) {
          if ($id -cin $remaining.pages) { $null = Read-TabState "close $id" }
        }
      }
    }
  } finally {
    [ordered]@{
      version=$version; mainPid=$main.Id; logicalProcessors=[Environment]::ProcessorCount
      cycles=$Cycles; tabs=$Tabs; workspace=[bool]$Workspace; passed=$passed; durationMs=$clock.ElapsedMilliseconds
      samples=$samples; steps=$steps
    } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $OutputPath -Encoding utf8
  }
}
