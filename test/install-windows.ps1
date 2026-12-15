param([Parameter(Mandatory)][string] $Archive, [switch] $ExerciseStartup)
# Run in a separate PowerShell process. Only disposable GitHub runners exercise the real startup path.
$ErrorActionPreference = 'Stop'
if ($ExerciseStartup -and ($env:GITHUB_ACTIONS -ne 'true' -or $env:MESH_RUNNER_ENVIRONMENT -ne 'github-hosted')) {
    throw 'The startup test requires a GitHub-hosted runner.'
}
$archivePath = (Resolve-Path -LiteralPath $Archive).Path
if ((Get-FileHash -LiteralPath $archivePath).Hash -ne ((Get-Content -LiteralPath "$archivePath.sha256") -split ' ')[0]) {
    throw 'Archive checksum mismatch.'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$parent = (Get-Item -LiteralPath ([IO.Path]::GetTempPath())).FullName.TrimEnd('\')
$name = 'Mesh setup МЭШ ' + [guid]::NewGuid().ToString('N')
$temp = Join-Path $parent $name
$folder = Join-Path $temp 'ZIP'
$root = Join-Path $temp 'Install'
$command = Join-Path $folder 'Install.ps1'
$pairing = Join-Path $root 'app\extension\connection.json'
$bin = Join-Path $temp 'bin'
$env:MESH_TEST_NODE = (Get-Command node.exe).Source
$windowsShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$env:LOCALAPPDATA = $env:USERPROFILE = $env:APPDATA = $temp
$env:PATH = "$bin;$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
$flags = @('-SkipBrowser')
if (!$ExerciseStartup) { $flags += '-SkipStartup' }

function Invoke-TestSetup([switch] $Uninstall, [switch] $ExpectError) {
    $options = $flags
    if ($Uninstall) { $options += '-Uninstall' }
    & $windowsShell -NoProfile -ExecutionPolicy Bypass -File $command -InstallRoot $root @options
    if (($LASTEXITCODE -ne 0) -ne [bool]$ExpectError) { throw "Unexpected setup exit code $LASTEXITCODE" }
}

try {
    New-Item -Path $bin -ItemType Directory | Out-Null
    [IO.Compression.ZipFile]::ExtractToDirectory($archivePath, $folder)
    if (Test-Path -LiteralPath (Join-Path $folder 'payload\app\extension\connection.json')) { throw 'Private key in ZIP.' }
    foreach ($client in @('codex','claude')) {
        Set-Content -LiteralPath (Join-Path $bin "$client.cmd") -Encoding ASCII -Value '@"%MESH_TEST_NODE%" "%~dp0mock.cjs" %~n0 %*'
    }
    Set-Content -LiteralPath (Join-Path $bin 'mock.cjs') -Encoding ASCII -Value @'
const fs = require('node:fs');
const [client,,op,...args] = process.argv.slice(2);
const path = __dirname + '/' + client + '.json';
if (op === 'get') {
  if (!fs.existsSync(path)) process.exit(1);
  const transport = JSON.parse(fs.readFileSync(path));
  console.log(client === 'codex' ? JSON.stringify({transport}) :
    'Scope: User config\nCommand: ' + transport.command + '\nArgs: ' + transport.args[0]);
} else if (op === 'add') {
  if (fs.existsSync(path)) process.exit(1);
  const [command,server] = args.slice(args.indexOf('--') + 1);
  fs.writeFileSync(path,JSON.stringify({type:'stdio',command,args:[server]}));
} else if (op === 'remove') fs.unlinkSync(path);
else process.exit(2);
'@
    Invoke-TestSetup
    if (!(Test-Path -LiteralPath (Join-Path $folder 'AutoUpdate.cmd'))) { throw 'Missing update command.' }
    $updater = Join-Path $root 'app\scripts\Update.ps1'
    $flag = Join-Path $root 'auto-update.enabled'
    if (Test-Path -LiteralPath $flag) { throw 'Updates enabled without consent.' }
    & $windowsShell -NoProfile -ExecutionPolicy Bypass -File $updater -Mode Automatic
    if ($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $root 'last-update.txt'))) { throw 'Unexpected update check.' }
    Set-Content -LiteralPath $flag -Value '1'
    & $windowsShell -NoProfile -ExecutionPolicy Bypass -File $updater -Mode Disable
    if ($LASTEXITCODE -or (Test-Path -LiteralPath $flag)) { throw 'Failed to disable updates.' }
    $module = Join-Path $root 'app\scripts\update.mjs'
    & $env:MESH_TEST_NODE --input-type=module -e "import {pathToFileURL} from 'node:url'; const {newer}=await import(pathToFileURL(process.argv[2])); if(!newer('0.13.0','0.12.9')||newer('0.12.9','0.13.0')||newer('0.13.0','0.13.0'))process.exit(1)" fixture $module
    if ($LASTEXITCODE) { throw 'Updater dependency or version test failed.' }
    if (!(Test-Path -LiteralPath (Join-Path $folder 'Pair.cmd'))) { throw 'Missing pairing command.' }
    $initial = Get-Content -Raw -LiteralPath $pairing | ConvertFrom-Json
    $store = @{ origin = 'chrome-extension://' + ('a' * 32); token = 'b' * 64 }
    $initial | Add-Member -NotePropertyName storePair -NotePropertyValue $store
    Set-Content -LiteralPath $pairing -Encoding ASCII -Value ($initial | ConvertTo-Json -Compress)
    $old = Join-Path $root 'app\obsolete.txt'
    Set-Content -LiteralPath $old -Value 'must disappear on update'
    $codex = Join-Path $bin 'codex.json'
    $claude = Join-Path $bin 'claude.json'
    foreach ($file in @($codex,$claude)) {
        $config = Get-Content -LiteralPath $file -Encoding UTF8 -Raw | ConvertFrom-Json
        $expectedNode = $config.command
        $config.command = Join-Path $root 'runtime\node-v22.0.0\node.exe'
        [IO.File]::WriteAllText($file, ($config | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
    }
    Invoke-TestSetup
    if (Test-Path -LiteralPath $old) { throw 'Obsolete file left behind.' }
    $updated = Get-Content -Raw -LiteralPath $pairing | ConvertFrom-Json
    if (!$initial.issuedAt -or $updated.issuedAt -ne $initial.issuedAt -or $updated.token -cne $initial.token -or $updated.storePair.token -cne $store.token -or
        $updated.storePair.origin -cne $store.origin) { throw 'Pairing changed during upgrade.' }
    $key = (Get-FileHash -LiteralPath $pairing).Hash
    foreach ($file in @($codex,$claude)) {
        if ((Get-Content -LiteralPath $file -Encoding UTF8 -Raw | ConvertFrom-Json).command -ne $expectedNode) {
            throw 'Runtime path not updated.'
        }
    }
    Invoke-TestSetup
    foreach ($asset in 'popup.js','sky.png','horizon.png','popup.html','popup.css','icons\brand.png','icons\icon16.png','icons\icon32.png','icons\icon48.png','icons\icon128.png') {
        if (!(Test-Path -LiteralPath (Join-Path $root "app\extension\$asset"))) { throw "Missing $asset" }
    }
    # Exercise the actual WPF worker against disposable clients. No shell, Chrome, clipboard or HKCU.
    if (!$ExerciseStartup) {
        . (Join-Path $folder 'Wizard.ps1')
        Initialize-MeshWizard 'test' (Get-MeshClients) (Split-Path -Parent $pairing) $true
        if (!$ui.Codex.IsChecked -or !$ui.Claude.IsChecked) { throw 'Mock clients not found' }
        $ui.Claude.IsChecked = $false
        Start-WizardInstall -InstallRoot $root -SkipStartup
        do {
            Start-Sleep -Milliseconds 100
            Update-WizardInstall
        } while ($ui.Page -eq 'Install')
        if ($ui.Page -ne 'Chrome' -or !$ui.Results.Codex -or $ui.Results.Claude -or $ui.Bar.Value -lt 85) {
            throw "Unexpected wizard state $($ui.Page) $($ui.Failure.Text)"
        }
    }
    $custom = '{"type":"stdio","command":"manual.exe","args":["custom.js"]}'
    Set-Content -LiteralPath $codex -Encoding ASCII -Value $custom
    $manifest = Join-Path $folder 'payload\app\extension\manifest.json'
    $original = [IO.File]::ReadAllBytes($manifest)
    Set-Content -LiteralPath $manifest -Encoding ASCII -Value '{"version":"0.0.0"}'
    Invoke-TestSetup -ExpectError
    [IO.File]::WriteAllBytes($manifest, $original)
    if ((Get-FileHash -LiteralPath $pairing).Hash -ne $key) { throw 'Failed update damaged the installation.' }
    if ($ExerciseStartup) {
        $script = Join-Path $folder 'payload\app\src\bridge.mjs'
        $original = [IO.File]::ReadAllBytes($script)
        Add-Content -LiteralPath $script -Encoding ASCII -Value 'process.exit(1);'
        Invoke-TestSetup -ExpectError
        [IO.File]::WriteAllBytes($script, $original)
        if ((Get-FileHash -LiteralPath (Join-Path $root 'app\src\bridge.mjs')).Hash -ne
            (Get-FileHash -LiteralPath $script).Hash) { throw 'No rollback after a bridge startup failure.' }
    }
    $profile = Join-Path $root 'Chrome'
    New-Item -Path $profile -ItemType Directory | Out-Null
    Invoke-TestSetup -Uninstall
    if ((Test-Path -LiteralPath $claude) -or (Test-Path -LiteralPath $pairing) -or !(Test-Path -LiteralPath $profile) -or
        (Get-Content -LiteralPath $codex) -ne $custom) { throw 'Uninstall did not preserve the expected boundaries.' }
    Write-Host 'Installer smoke test passed.'
} finally {
    $target = Get-Item -LiteralPath $temp -ErrorAction SilentlyContinue
    if ($target -and $target.Parent.FullName -eq $parent -and $target.Name -eq $name -and
        !($target.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $target.FullName -Recurse -Force
    }
}
