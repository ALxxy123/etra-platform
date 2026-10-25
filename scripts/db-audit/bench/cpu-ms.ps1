param([Parameter(Mandatory)][string]$DataDir)
# Cumulative CPU milliseconds (user+kernel) of the postmaster at $DataDir and its children only.
$pm = [int](Get-Content (Join-Path $DataDir 'postmaster.pid'))[0]
$sum = (Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" |
  Where-Object { $_.ProcessId -eq $pm -or $_.ParentProcessId -eq $pm } |
  ForEach-Object { $_.UserModeTime + $_.KernelModeTime } | Measure-Object -Sum).Sum
[int64]($sum / 10000)
