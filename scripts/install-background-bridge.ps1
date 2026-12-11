param([switch] $Remove, [string] $NodePath)

$ErrorActionPreference = 'Stop'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$entry = 'MeshMcpBridge'
if ($Remove) {
    Remove-ItemProperty -LiteralPath $runKey -Name $entry -ErrorAction SilentlyContinue
    return
}

$node = if ($NodePath) { (Resolve-Path -LiteralPath $NodePath).Path } else { (Get-Command node.exe).Source }
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$launcher = Join-Path $PSScriptRoot 'start-bridge.vbs'
if (-not (Test-Path -LiteralPath $wscript) -or -not (Test-Path -LiteralPath $launcher)) {
    throw 'Windows Script Host or the bridge launcher is missing.'
}
$launchCommand = '"{0}" "{1}" "{2}"' -f $wscript, $launcher, $node
New-ItemProperty -Path $runKey -Name $entry -Value $launchCommand -PropertyType String -Force | Out-Null
Start-Process -FilePath $wscript -ArgumentList ('"{0}" "{1}"' -f $launcher, $node) -WindowStyle Hidden
