# Measure the installed renderer's own selection path for two dedicated fixtures.
# Times exclude bridge round trips. A frame callback is not a pixel measurement.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $OutputPath,
  [Parameter(Mandatory)][string] $OtherChat,
  [ValidateRange(5,100)][int] $Pairs = 25
)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $OutputPath){throw 'Choose a new report name.'}
$exe="$env:LOCALAPPDATA\Programs\Go7 Workhorse Dev\Go7 Workhorse.exe"
$version=[Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion
$root="$env:APPDATA\Go7 Workhorse Dev"
$b=Get-Content -LiteralPath "$root\workhorse-bridge.json" -Raw | ConvertFrom-Json
if($b.install -ne 'development' -or $b.url -notmatch '^http://127\.0\.0\.1:\d+$' -or !$b.token){throw 'Expected Dev.'}
$main=Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort ([uri]$b.url).Port -LocalAddress '127.0.0.1').OwningProcess
if($main.Path -ne $exe -or $main.MainWindowTitle -ne 'Workhorse DEV'){throw 'Unexpected listener.'}
function Invoke-SwitchCheck($body){
  $r=Invoke-RestMethod -Method Post -Uri "$($b.url)/bots" -ContentType 'application/json' -TimeoutSec 8 -MaximumRedirection 0 -Headers @{
    Authorization="Bearer $($b.token)"
  } -Body ($body | ConvertTo-Json -Compress)
  $reply=$r.text | ConvertFrom-Json
  if(!$reply.ok){throw 'Dev did not accept this operation.'}
  return $reply
}
function Get-Selection { Invoke-SwitchCheck @{action='browser-add';name='probe';message='read'} }
$start=Get-Selection
$first=$start.session
if(!$first -or $start.pages.Count -or $first -eq $OtherChat){throw 'Choose two distinct fixtures with an empty pane.'}
$saved=Get-Content -LiteralPath "$root\workhorse-state.json" -Raw | ConvertFrom-Json -Depth 100
foreach($id in @($first,$OtherChat)){
  $chat=@($saved.sessions|Where-Object id -CEQ $id)
  $project=@($saved.projects|Where-Object id -CEQ $chat[0].projectId)
  if($chat.Count -ne 1 -or $chat[0].parentId -or $project.Count -ne 1 -or $project[0].name -notmatch '^Desk check [a-f0-9]{8}$'){
    throw 'Expected two test chats.'
  }
}
$saved=$null
$rows=[Collections.Generic.List[object]]::new()
$clock=[Diagnostics.Stopwatch]::StartNew()
$last=-21000
$expected=$first
try{
  for($i=0;$i -lt 2*$Pairs;$i++){
    if($clock.ElapsedMilliseconds-$last -ge 12000){
      $null=Invoke-SwitchCheck @{action='browser-add';name='probe';message='record'}
      $last=$clock.ElapsedMilliseconds
    }
    $before=Invoke-SwitchCheck @{action='browser-add';name='probe';message='stream'}
    if($before.session -cne $expected -or $before.status -ne 'idle'){throw 'Selection or status changed.'}
    $id=if($i%2){$first}else{$OtherChat}
    $reply=Invoke-SwitchCheck @{action='select-chat';name='measure';chat=$id}
    if($reply.sessionId -cne $id -or $reply.mode -ne 'measure' -or (Get-Selection).session -cne $id){throw 'Unexpected switch target.'}
    $expected=$id
    $rows.Add(($reply|Select-Object committed,frame,visible,focus,settled))
  }
}finally{
  if($last -ge 0) {
    $null=Invoke-SwitchCheck @{action='browser-add';name='probe';message='record-end'}
  }
  if($expected -ceq $OtherChat -and (Get-Selection).session -ceq $OtherChat){
    $null=Invoke-SwitchCheck @{action='select-chat';name='fast';chat=$first}
  }
  [ordered]@{version=$version;pairs=$Pairs;main=$main.Id;ms=$clock.ElapsedMilliseconds;rows=$rows} |
    ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputPath -Encoding utf8
}
if(@($rows|Where-Object {$null -eq $_.frame -or $null -eq $_.committed}).Count){throw 'Missing renderer timings.'}
