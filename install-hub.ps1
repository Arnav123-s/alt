# Lets Windows keep the hub running: at sign-in, and a look every five minutes. Undo: install-hub.ps1 -Remove
# -BeforeSignIn: already when the computer starts, with nobody signed in (needs an administrator window; no password is kept).
# It stays that way at the next update. Back to sign-in only: -AfterSignIn
param([switch]$Remove, [switch]$BeforeSignIn, [switch]$AfterSignIn)
if ($Remove) { Unregister-ScheduledTask 'G2 Hub' -Confirm:$false; 'Removed.'; return }
$me = whoami
$a = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$((Get-Command node).Source)`" hub.mjs" -WorkingDirectory $PSScriptRoot
$t = @((New-ScheduledTaskTrigger -AtLogOn -User $me), (New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)))
# Priority 5: Windows' own choice for a task is 7, which puts the listener and Hermes behind everything else (2026-12-31).
$s = New-ScheduledTaskSettingsSet -Priority 5 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
$early = $BeforeSignIn -or (-not $AfterSignIn -and "$((Get-ScheduledTask 'G2 Hub' -ErrorAction SilentlyContinue).Principal.LogonType)" -eq 'S4U')
if ($early) { $b = New-ScheduledTaskTrigger -AtStartup; $b.Delay = 'PT20S'; $t += $b }
$p = New-ScheduledTaskPrincipal -UserId $me -LogonType $(if ($early) { 'S4U' } else { 'Interactive' })
Register-ScheduledTask -TaskName 'G2 Hub' -Action $a -Trigger $t -Settings $s -Principal $p -Description 'Keeps the G2 glasses hub running' -Force -ErrorAction Stop | Out-Null
Remove-Item "$HOME\.g2-hub\off" -ErrorAction SilentlyContinue # "hub.mjs stop" leaves this, to stay off
Start-ScheduledTask 'G2 Hub'; Start-Sleep 6; "G2 Hub: $((Get-ScheduledTask 'G2 Hub').State), next look $((Get-ScheduledTaskInfo 'G2 Hub').NextRunTime), $(if ($early) { 'also with nobody signed in' } else { 'once you are signed in' })"
