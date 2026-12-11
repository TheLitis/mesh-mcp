param(
    [string] $InstallRoot = (Join-Path $env:LOCALAPPDATA 'MeshMcp'),
    [switch] $SkipBrowser,
    [switch] $SkipStartup
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)

function Find-Executable {
    param([string[]] $Names, [string[]] $Paths)
    foreach ($name in $Names) {
        $command = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($command) { return $command.Source }
    }
    foreach ($path in $Paths) {
        if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
    }
}

function Get-ExistingPairing {
    param([string] $Path)
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        return (Get-Content -Raw -LiteralPath $Path | ConvertFrom-Json).token
    }
    if ($SkipStartup) { return }
    $startup = Get-ItemPropertyValue -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' `
        -Name 'MeshMcpBridge' -ErrorAction SilentlyContinue
    if ($startup -notmatch '"([^"\r\n]+\\scripts\\start-bridge\.vbs)"') { return }
    $previousRoot = Split-Path -Parent (Split-Path -Parent $Matches[1])
    $previousConfig = Join-Path $previousRoot 'extension\connection.json'
    if (Test-Path -LiteralPath $previousConfig -PathType Leaf) {
        return (Get-Content -Raw -LiteralPath $previousConfig | ConvertFrom-Json).token
    }
}

function Register-Codex {
    if (!$codex) { return 'приложение не найдено' }
    $ErrorActionPreference = 'Continue'
    & $codex mcp get mesh --json *> $null
    if ($LASTEXITCODE -eq 0) { return 'сохранена существующая запись mesh' }
    & $codex mcp add mesh -- $node $server *> $null
    if ($LASTEXITCODE -eq 0) { return 'MCP подключён' }
    throw "Codex не добавил MCP (код $LASTEXITCODE)."
}

function Register-Claude {
    if (!$claude) { return 'приложение не найдено' }
    $ErrorActionPreference = 'Continue'
    $output = & $claude mcp add --scope user --transport stdio mesh -- $node $server 2>&1
    if ($LASTEXITCODE -eq 0) { return 'MCP подключён' }
    if (($output -join "`n") -match '(?i)MCP server mesh already exists') {
        return 'сохранена существующая запись mesh'
    }
    throw "Claude Code не добавил MCP (код $LASTEXITCODE)."
}

try {
    Write-Host 'Установка МЭШ MCP'
    $payload = Join-Path $PSScriptRoot 'payload'
    $runtimeSrc = Get-ChildItem -LiteralPath (Join-Path $payload 'runtime') -Directory | Select-Object -First 1
    $appSrc = Join-Path $payload 'app'
    if (!$runtimeSrc -or !(Test-Path -LiteralPath (Join-Path $runtimeSrc.FullName 'node.exe')) -or
        !(Test-Path -LiteralPath (Join-Path $appSrc 'src\server.mjs')) -or
        !(Test-Path -LiteralPath (Join-Path $appSrc 'node_modules\@modelcontextprotocol\sdk\package.json'))) {
        throw 'Распакуйте ZIP целиком и запустите Install.cmd из распакованной папки.'
    }
    $root = [IO.Path]::GetFullPath($InstallRoot)
    $app = Join-Path $root 'app'
    $extension = Join-Path $app 'extension'
    $connection = Join-Path $extension 'connection.json'
    $runtime = Join-Path (Join-Path $root 'runtime') $runtimeSrc.Name
    $node = Join-Path $runtime 'node.exe'
    $server = Join-Path $app 'src\server.mjs'
    $mutex = New-Object System.Threading.Mutex($false, 'Local\MeshMcpSetup')
    $locked = $mutex.WaitOne(0)
    if (!$locked) { throw 'Установка уже выполняется.' }

    New-Item -ItemType Directory -Force -Path $app, (Split-Path -Parent $runtime) | Out-Null
    if (!(Test-Path -LiteralPath $node -PathType Leaf)) {
        Copy-Item -LiteralPath $runtimeSrc.FullName -Destination (Split-Path -Parent $runtime) -Recurse -Force
    }
    $null = & "$env:SystemRoot\System32\robocopy.exe" $appSrc $app /E /XF connection.json /R:2 /W:1
    if ($LASTEXITCODE -ge 8) { throw 'Часть файлов не скопировалась. Закройте установщик и запустите его ещё раз.' }

    $token = Get-ExistingPairing -Path $connection
    if (!$token) {
        $bytes = New-Object byte[] 32
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $token = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }
    if ($token -cnotmatch '^[a-f0-9]{64}$') { throw 'Сохранённый ключ подключения повреждён.' }
    $existing = if (Test-Path -LiteralPath $connection -PathType Leaf) {
        Get-Content -Raw -LiteralPath $connection | ConvertFrom-Json
    }
    if (!$existing.autoConnect) {
        $settings = @{ token = $token; autoConnect = $true } | ConvertTo-Json -Compress
        [IO.File]::WriteAllText($connection, $settings, (New-Object Text.UTF8Encoding($false)))
    }

    if (!$SkipStartup) {
        & (Join-Path $app 'scripts\install-background-bridge.ps1') -NodePath $node
        $connected = $null
        for ($i = 0; !$connected -and $i -lt 12; $i++) {
            try {
                $connected = Invoke-RestMethod -Uri 'http://127.0.0.1:48237/status' `
                    -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 1
            } catch { Start-Sleep -Milliseconds 250 }
        }
        if ($connected.protocol -ne 1) { throw 'Локальный процесс не ответил на порту 48237. Проверьте прежнюю установку МЭШ MCP.' }
    }

    $codexBin = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
    $codexPaths = @(Get-ChildItem -Path (Join-Path $codexBin '*\codex.exe') -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -ExpandProperty FullName)
    $codex = Find-Executable -Names @('codex.exe', 'codex.cmd') -Paths $codexPaths
    $claude = Find-Executable -Names @('claude.exe', 'claude.cmd') `
        -Paths @((Join-Path $env:USERPROFILE '.local\bin\claude.exe'), (Join-Path $env:APPDATA 'npm\claude.cmd'))
    $failed = $false
    foreach ($client in @('Codex', 'Claude')) {
        try { Write-Host ('{0}: {1}' -f $client, (& "Register-$client")) }
        catch { $failed = $true; Write-Warning $_.Exception.Message }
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
    if (!$codex -and !$claude) { Write-Host 'Запустите Install.cmd ещё раз после установки Codex или Claude Code.' }
    if ($failed) { exit 1 }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($mutex) {
        if ($locked) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
}
