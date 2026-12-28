# Run as an administrator when SSH and the interactive desktop use different accounts.
param(
  [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$DesktopUser,
  [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$Sender,
  [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_,-]+$')][string]$Agents,
  [ValidateSet('visible','headless')][string]$Mode='visible'
)
$ErrorActionPreference='Stop'
$account="$env:COMPUTERNAME\$DesktopUser"
$sid=([Security.Principal.NTAccount]$account).Translate([Security.Principal.SecurityIdentifier]).Value
$profilePath=(Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$sid").ProfileImagePath
$dest=Join-Path $profilePath '.collably'
New-Item -ItemType Directory -Path $dest -Force | Out-Null
foreach($name in 'collab.cjs','providers.cjs','platforms.cjs','worker.cjs','client.json'){
  Copy-Item "$env:USERPROFILE\.collably\$name" $dest -Force
}
$code=@"
Set-Location (Join-Path `$env:USERPROFILE '.collably')
New-Item -ItemType Directory workspace -Force | Out-Null
node collab.cjs enable '$Sender' '$Agents' '$Mode' workspace
exit `$LASTEXITCODE
"@
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($code))
$action=New-ScheduledTaskAction -Execute powershell.exe -Argument "-NoProfile -WindowStyle Hidden -EncodedCommand $encoded"
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$task='Collably-Setup-'+[guid]::NewGuid()
Register-ScheduledTask -TaskName $task -Action $action -Principal $principal | Out-Null
try {
  Start-ScheduledTask $task
  Start-Sleep 2
  for($i=0;$i -lt 15 -and (Get-ScheduledTask $task).State -eq 'Running';$i++){Start-Sleep 1}
  if((Get-ScheduledTaskInfo $task).LastTaskResult -ne 0){throw 'Setup failed. Check the desktop session and agent names.'}
  Get-ScheduledTask "Collably-Worker-$sid" | Select-Object TaskName,State
} finally {
  Unregister-ScheduledTask $task -Confirm:$false
}
