param(
    [string] $InstallRoot = (Join-Path $env:LOCALAPPDATA 'MeshMcp'),
    [switch] $SkipBrowser,
    [switch] $SkipStartup,
    [switch] $SkipCodex,
    [switch] $SkipClaude,
    [string] $ExpectedVersion,
    [Collections.Concurrent.ConcurrentQueue[object]] $ProgressQueue,
    [switch] $Uninstall
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)

function Write-SetupStep([int]$Percent, [string]$Label) {
    if ($ProgressQueue) { $ProgressQueue.Enqueue(@{ Percent = $Percent; Label = $Label }) }
}
. (Join-Path $PSScriptRoot 'Setup.ps1')
try {
    if ($Uninstall) { Write-Host 'Удаление МЭШ mcp' } else { Write-Host 'Установка МЭШ mcp' }
    Write-SetupStep 8 'Проверяем содержимое архива'
    $payload = Join-Path $PSScriptRoot 'payload'
    $runtimeSrc = Get-ChildItem -LiteralPath (Join-Path $payload 'runtime') -Directory | Select-Object -First 1
    $appSrc = Join-Path $payload 'app'
    if (!$runtimeSrc -or !(Test-Path -LiteralPath (Join-Path $runtimeSrc.FullName 'node.exe')) -or
        !(Test-Path -LiteralPath (Join-Path $appSrc 'src\server.mjs')) -or
        !(Test-Path -LiteralPath (Join-Path $appSrc 'node_modules\@modelcontextprotocol\sdk\package.json'))) {
        throw 'Распакуйте ZIP целиком и запустите Install.cmd из распакованной папки.'
    }
    $root = [IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
    $app = Join-Path $root 'app'
    $extension = Join-Path $app 'extension'
    $connection = Join-Path $extension 'connection.json'
    $runtime = Join-Path (Join-Path $root 'runtime') $runtimeSrc.Name
    $node = Join-Path $runtime 'node.exe'
    $server = Join-Path $app 'src\server.mjs'
    $mutex = New-Object System.Threading.Mutex($false, 'Local\MeshMcpSetup')
    $locked = $mutex.WaitOne(0)
    if (!$locked) { throw 'Установка уже выполняется.' }

    if ($runtimeSrc.Name -notmatch '^node-v\d+\.\d+\.\d+$') { throw 'Неизвестный каталог Node.js.' }
    $hadApp = Test-Path -LiteralPath $app
    if ($ExpectedVersion -and (!$hadApp -or
        (Get-Content -Raw -LiteralPath (Join-Path $app 'package.json') | ConvertFrom-Json).version -ne $ExpectedVersion)) {
        throw 'Установка изменилась во время загрузки.'
    }
    if ($hadApp) {
        $current = Get-Item -LiteralPath $app
        if (($current.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-Content -Raw -LiteralPath (Join-Path $app 'package.json') | ConvertFrom-Json).name -ne 'mesh-mcp') {
            throw 'В выбранном каталоге находится другое приложение.'
        }
    }
    $runtimeRoot = Join-Path $root 'runtime'
    if ((Test-Path -LiteralPath $runtimeRoot) -and ((Get-Item -LiteralPath $runtimeRoot).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Ожидался обычный каталог runtime.'
    }
    if ($Uninstall -and !$hadApp) { Write-Host 'МЭШ mcp уже удалён.'; return }
    if (!$SkipStartup) { $priorStartup = Get-MeshStartup }

    $existing = if (Test-Path -LiteralPath $connection -PathType Leaf) {
        Get-Content -Raw -LiteralPath $connection | ConvertFrom-Json
    }
    $token = $existing.token
    if (!$token) {
        $bytes = New-Object byte[] 32
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $token = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }
    if ($token -cnotmatch '^[a-f0-9]{64}$') { throw 'Сохранённый ключ подключения повреждён.' }

    if (!$Uninstall) {
        New-Item -ItemType Directory -Force -Path $runtimeRoot | Out-Null
        $stageName = 'stage-' + [guid]::NewGuid().ToString('N')
        $stage = Join-Path $root $stageName
        $pendingApp = Join-Path $stage 'app'
        $backup = Join-Path $stage 'previous'
        $settings = @{ token = $token; autoConnect = $true }
        $settings.issuedAt = if ($existing.issuedAt) { $existing.issuedAt } else { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
        if ($existing.storePair) { $settings.storePair = $existing.storePair }
        $settings = $settings | ConvertTo-Json -Compress
        try {
            New-Item -ItemType Directory -Path $stage | Out-Null
            Write-SetupStep 24 'Копируем сервер и расширение'
            $null = & "$env:SystemRoot\System32\robocopy.exe" $appSrc $pendingApp /E /XF connection.json /MT:8 /R:2 /W:1 /NP /NFL /NDL
            if ($LASTEXITCODE -ge 8) { throw 'Не удалось подготовить новую версию.' }
            [IO.File]::WriteAllText((Join-Path $pendingApp 'extension\connection.json'), $settings, (New-Object Text.UTF8Encoding($false)))
            $package = Get-Content -Raw -LiteralPath (Join-Path $pendingApp 'package.json') | ConvertFrom-Json
            $manifest = Get-Content -Raw -LiteralPath (Join-Path $pendingApp 'extension\manifest.json') -Encoding UTF8 | ConvertFrom-Json
            if ($package.name -ne 'mesh-mcp' -or !$package.version -or $package.version -ne $manifest.version) {
                throw 'Версии сервера и расширения в архиве не совпадают.'
            }
            if (!(Test-Path -LiteralPath $runtime)) {
                $nextRuntime = Join-Path $stage $runtimeSrc.Name
                Copy-Item -LiteralPath $runtimeSrc.FullName -Destination $nextRuntime -Recurse
                [IO.Directory]::Move($nextRuntime, $runtime)
            }
            Write-SetupStep 46 'Проверяем Node.js и зависимости'
            if ((Get-FileHash -LiteralPath $node).Hash -ne (Get-FileHash -LiteralPath (Join-Path $runtimeSrc.FullName 'node.exe')).Hash) {
                throw 'Контрольная сумма установленной среды Node.js не совпадает с архивом.'
            }
            Push-Location -LiteralPath $pendingApp
            try {
                & $node --input-type=module -e "import '@modelcontextprotocol/sdk/server/mcp.js'; import './src/extension-mesh.mjs'; import './src/compact.mjs'; import './src/mesh.mjs'; import './src/browser.mjs'; import './extension/dom.js'; import './extension/assessment.js'; import './extension/media.js'; import './extension/launch.js'"
                if ($LASTEXITCODE -ne 0) { throw 'Новая версия не прошла проверку зависимостей.' }
                foreach ($script in @('src/server.mjs', 'extension/worker.js', 'extension/popup.js')) {
                    & $node --check $script
                    if ($LASTEXITCODE -ne 0) { throw "Новая версия не прошла проверку $script." }
                }
            } finally { Pop-Location }

            Write-SetupStep 64 'Запускаем локальный мост'
            if (!$SkipStartup) { $previousNode = Stop-MeshBridge }
            try {
                if ($hadApp) { [IO.Directory]::Move($app, $backup) }
                [IO.Directory]::Move($pendingApp, $app)
                $installed = $true
                if (!$SkipStartup) {
                    $newBridge = Start-MeshBridge $node $package.version
                    & (Join-Path $app 'scripts\install-background-bridge.ps1') -NodePath $node -RegisterOnly
                }
            } catch {
                if ($newBridge -and !$newBridge.HasExited) { $newBridge.Kill(); $null = $newBridge.WaitForExit(5000) }
                if ($installed) { [IO.Directory]::Move($app, $pendingApp) }
                if (Test-Path -LiteralPath $backup) { [IO.Directory]::Move($backup, $app) }
                if ($previousNode) {
                    Start-Process -FilePath $previousNode -ArgumentList ('"' + (Join-Path $app 'src\bridge.mjs') + '"') -WindowStyle Hidden
                }
                throw
            }
            $committed = $true
            Write-Host "Установлена версия $($package.version)."
        } finally {
            if ($committed -or !(Test-Path -LiteralPath $backup)) {
                Remove-SetupDirectory $stage $root $stageName
            } else {
                Write-Warning "Сохранена предыдущая установка: $backup"
            }
        }
    } elseif (!$SkipStartup) {
        $null = Stop-MeshBridge
        if ($priorStartup) { Remove-ItemProperty -LiteralPath $runKey -Name $runEntry }
    }

    $clients = Get-MeshClients
    $failed = $false
    foreach ($client in @('Codex', 'Claude')) {
        if (!$Uninstall -and (($client -eq 'Codex' -and $SkipCodex) -or ($client -eq 'Claude' -and $SkipClaude))) { continue }
        Write-SetupStep 85 "Подключаем $client"
        try {
            $result = Set-MeshClient $client $clients[$client]
            Write-Host ('{0}: {1}' -f $client, $result)
            if ($ProgressQueue) { $ProgressQueue.Enqueue(@{ Client = $client; Result = $result }) }
        }
        catch { $failed = $true; Write-Warning $_.Exception.Message }
    }

    if ($Uninstall) {
        if ($failed) { throw 'Проверьте регистрации клиентов и повторите удаление.' }
        Remove-SetupDirectory $app $root 'app'
        foreach ($file in @('auto-update.enabled','last-update.txt')) {
            $path = Join-Path $root $file
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
        }
        foreach ($folder in Get-ChildItem -LiteralPath $runtimeRoot -Directory) {
            $candidate = Join-Path $folder.FullName 'node.exe'
            if ((Test-ManagedRuntime $candidate) -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
                Remove-SetupDirectory $folder.FullName $runtimeRoot $folder.Name
            }
        }
        Write-Host 'МЭШ mcp удалён. Удалите расширение через chrome://extensions. Профиль Chrome сохранён.'
        return
    }
    if (!$SkipBrowser) {
        $chromePaths = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) |
            Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' }
        $chrome = Find-Executable -Names @('chrome.exe') -Paths $chromePaths
        if ($chrome) { Start-Process -FilePath $chrome -ArgumentList 'chrome://extensions' }
        try {
            Set-Clipboard -Value $extension
            Write-Host 'Путь к расширению скопирован.'
        } catch { Write-Host "Путь к расширению: $extension" }
        Write-Host "В профиле Chrome с МЭШ откройте chrome://extensions, включите «Режим разработчика» и нажмите «Загрузить распакованное расширение»."
        Write-Host "Вставьте путь к папке: $extension"
        Write-Host 'Перезапустите открытый Codex или Claude Code и попросите показать расписание МЭШ.'
    }
    if (!$clients.Codex -and !$clients.Claude) { Write-Host 'Запустите Install.cmd ещё раз после установки Codex или Claude Code.' }
    if ($failed -and $ProgressQueue) { throw 'Не удалось зарегистрировать MCP в выбранных приложениях.' }
    if ($failed) { exit 1 }
    Write-SetupStep 100 'Установка завершена'
} catch {
    if ($ProgressQueue) { throw }
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($mutex) {
        if ($locked) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
}
