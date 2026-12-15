param(
    [ValidateSet('Menu','Enable','Disable','Check','Automatic','Status')]
    [string] $Mode = 'Menu'
)
$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $app
. (Join-Path $PSScriptRoot 'Setup.ps1')
$flag = Join-Path $root 'auto-update.enabled'
$log = Join-Path $root 'last-update.txt'
$version = (Get-Content -LiteralPath (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
$server = Join-Path $app 'src\server.mjs'
$token = (Get-Content -LiteralPath (Join-Path $app 'extension\connection.json') -Raw | ConvertFrom-Json).token

function Write-UpdateStatus([string] $Text) {
    Write-Host $Text
    Set-Content -LiteralPath $log -Encoding UTF8 -Value "$(Get-Date -Format s) $Text"
}

if ($Mode -eq 'Menu' -or $Mode -eq 'Status') {
    Write-Host "МЭШ mcp $version"
    Write-Host "Автоматические обновления при входе в Windows: $(Test-Path -LiteralPath $flag)"
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Encoding UTF8 }
    try {
        $state = Get-BridgeStatus
        Write-Host "Мост: $($state.version). Chrome подключён: $($state.browserConnected). Расширение: $($state.extensionVersion)"
        if (!$state.browserConnected -or $state.extensionVersion -ne $version) {
            Write-Host 'Перезагрузите расширение в chrome://extensions.'
        }
    } catch { Write-Host 'Нет связи с мостом на порту 48237. Проверьте запуск или повторите установку.' }
    $clients = Get-MeshClients
    foreach ($client in @('Codex','Claude')) {
        $result = 'приложение не найдено'
        if ($clients[$client]) {
            $result = 'регистрация отсутствует или изменена'
            $path = Get-MeshClientCommand $client $clients[$client]
            if ($path -and (Test-ManagedRuntime $path) -and (Test-Path -LiteralPath $path)) { $result = 'подключён' }
        }
        Write-Host "$client — $result"
    }
    if ($Mode -eq 'Status') { return }
    Write-Host '1. Включить обновления с GitHub при входе в Windows'
    Write-Host '2. Отключить автоматические обновления'
    Write-Host '3. Проверить и установить обновление сейчас'
    $choice = @{'1'='Enable'; '2'='Disable'; '3'='Check'}[(Read-Host 'Выберите действие или нажмите Enter для выхода')]
    if (!$choice) { return }
    $Mode = $choice
}

if ($Mode -eq 'Disable') {
    if (Test-Path -LiteralPath $flag -PathType Leaf) { Remove-Item -LiteralPath $flag }
    Write-Host 'Автоматические обновления отключены.'
    return
}
if ($Mode -eq 'Automatic' -and !(Test-Path -LiteralPath $flag -PathType Leaf)) { return }
$startup = Get-MeshStartup
if (!$startup -or $startup -notmatch ' "([^"]+)"$') { throw 'Запустите Install.cmd для настройки автозапуска.' }
$node = $Matches[1]
if ($Mode -eq 'Enable') {
    Set-Content -LiteralPath $flag -Value '1' -Encoding ASCII
    Write-Host 'Проверка включена со следующего входа в Windows.'
    return
}

function Test-MeshIdle {
    $inUse = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($server, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
    return !$inUse -and !(Get-BridgeStatus).busy
}
$mutex = New-Object System.Threading.Mutex($false, 'Local\MeshMcpUpdate')
$locked = $mutex.WaitOne(0)
try {
    if (!$locked) { return }
    if (!(Test-MeshIdle)) { Write-UpdateStatus 'Обновление отложено. Закройте клиенты MCP и повторите проверку.'; return }
    $name = 'update-' + [guid]::NewGuid().ToString('N')
    $stage = Join-Path $root $name
    New-Item -ItemType Directory -Path $stage | Out-Null
    $next = & $node (Join-Path $PSScriptRoot 'update.mjs') $version $stage
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось скачать релиз или проверить подпись OpenPGP.' }
    if (!$next) { Write-UpdateStatus 'Доступных обновлений нет.'; return }
    if ($next -notmatch '^\d+\.\d+\.\d+$' -or [version]$next -le [version]$version) { throw 'Недопустимая версия.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $folder = Join-Path $stage 'verified'
    [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $stage 'verified.zip'), $folder)
    $package = Get-Content -LiteralPath (Join-Path $folder 'payload\app\package.json') -Raw | ConvertFrom-Json
    if ($package.name -ne 'mesh-mcp' -or $package.version -ne $next) { throw 'Архив не соответствует релизу.' }
    $runtimes = @(Get-ChildItem -LiteralPath (Join-Path $folder 'payload\runtime') -Directory)
    if ($runtimes.Count -ne 1 -or $runtimes[0].Name -ne (Split-Path (Split-Path $node) -Leaf)) {
        throw 'Среда Node.js изменилась. Установите релиз вручную через Install.cmd.'
    }
    if (($Mode -eq 'Automatic' -and !(Test-Path -LiteralPath $flag)) -or !(Test-MeshIdle)) {
        Write-UpdateStatus 'Обновление отложено.'
        return
    }
    & "$PSHOME\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $folder 'Install.ps1') -InstallRoot $root -SkipBrowser -SkipClaude -SkipCodex -ExpectedVersion $version
    if ($LASTEXITCODE -ne 0) { throw 'Установка не завершена. Проверьте диагностику или запустите Install.cmd.' }
    Write-UpdateStatus "Установлена версия $next. Перезагрузите расширение в chrome://extensions."
    & $node (Join-Path $app 'src\bridge.mjs') --reload-extension
} catch {
    Write-UpdateStatus $_.Exception.Message
    exit 1
} finally {
    if ($stage -and (Test-Path -LiteralPath $stage)) { Remove-SetupDirectory $stage $root $name }
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
