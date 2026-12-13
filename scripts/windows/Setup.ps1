# Windows PowerShell 5.1. Paths and credentials are inherited from Install.ps1.
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runEntry = 'MeshMcpBridge'

function Test-ManagedRuntime([string] $Path) {
    $pattern = '^' + [regex]::Escape((Join-Path $root 'runtime')) + '\\node-v\d+\.\d+\.\d+\\node\.exe$'
    return $Path -match $pattern
}

function Get-MeshStartup {
    if (!(Test-Path -LiteralPath $runKey)) { return }
    # Windows PowerShell 5.1 can throw on a missing named value even with
    # SilentlyContinue. RegistryKey.GetValue returns null on first install.
    $key = Get-Item -LiteralPath $runKey -ErrorAction Stop
    try { $line = $key.GetValue($runEntry, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
    finally { $key.Close() }
    if ($line) {
        $launcher = Join-Path $app 'scripts\start-bridge.vbs'
        $pattern = '^"[^"]+\\wscript\.exe" "' + [regex]::Escape($launcher) + '" "([^"]+)"$'
        if ($line -notmatch $pattern -or !(Test-ManagedRuntime $Matches[1])) {
            throw 'Автозапуск MeshMcpBridge уже настроен для другой установки. Сначала отключите прежнюю регистрацию.'
        }
    }
    return $line
}

function Get-BridgeStatus {
    Invoke-RestMethod -Uri 'http://127.0.0.1:48237/status' -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 2
}

function Stop-MeshBridge {
    $listener = Get-NetTCPConnection -LocalPort 48237 -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -eq '127.0.0.1' } | Select-Object -First 1
    if (!$listener) { return }
    $process = Get-Process -Id $listener.OwningProcess -ErrorAction Stop
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$($process.Id)"
    $bridgeScript = Join-Path $app 'src\bridge.mjs'
    $pattern = '^"?' + [regex]::Escape([string]$info.ExecutablePath) + '"?\s+"?' + [regex]::Escape($bridgeScript) + '"?\s*$'
    if (!(Test-ManagedRuntime $info.ExecutablePath) -or $info.CommandLine -notmatch $pattern) {
        throw 'Порт 48237 занят другим процессом или установкой. Закройте её и повторите установку.'
    }
    $status = Get-BridgeStatus
    # 0.7.2 did not report its PID. Require both the old authenticated protocol and the exact installed command.
    if ($status.protocol -ne 1 -or ($status.pid -and $status.pid -ne $process.Id) -or $status.busy) {
        throw 'Мост занят или не подтвердил запуск. Завершите операции в МЭШ и повторите.'
    }
    $process.Kill()
    if (!$process.WaitForExit(5000)) { throw 'Не удалось перезапустить локальный процесс.' }
    return $info.ExecutablePath
}

function Start-MeshBridge([string] $Executable, [string] $ExpectedVersion) {
    $bridgeScript = Join-Path $app 'src\bridge.mjs'
    $bridge = Start-Process -FilePath $Executable -ArgumentList ('"' + $bridgeScript + '"') -WindowStyle Hidden -PassThru
    try {
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 150
            if ($bridge.HasExited) { break }
            try { $state = Get-BridgeStatus } catch { continue }
            if ($state.protocol -eq 1 -and $state.pid -eq $bridge.Id -and $state.version -eq $ExpectedVersion) {
                if ($state.browserConnected -and $state.extensionVersion -ne $ExpectedVersion) {
                    Write-Warning 'Перезагрузите расширение «МЭШ mcp» в Chrome.'
                }
                return $bridge
            }
        }
        throw "Мост версии $ExpectedVersion не подтвердил запуск. Проверьте порт 48237."
    } catch {
        if (!$bridge.HasExited) { $bridge.Kill(); $null = $bridge.WaitForExit(5000) }
        throw
    }
}

function Get-MeshClientCommand([string] $Client, [string] $Executable) {
    $ErrorActionPreference = 'Continue'
    if ($Client -eq 'Codex') {
        $raw = & $Executable mcp get mesh --json 2>$null
        if ($LASTEXITCODE -ne 0) { return }
        $entry = $raw -join [Environment]::NewLine | ConvertFrom-Json -ErrorAction Stop
        $transport = $entry.transport
        if ($transport.type -eq 'stdio' -and @($transport.args).Count -eq 1 -and $transport.args[0] -eq $server -and
            !$transport.cwd -and !$transport.env_vars -and !$transport.env.PSObject.Properties.Name -and $entry.enabled -ne $false) {
            return $transport.command
        }
    } else {
        $raw = & $Executable mcp get mesh 2>$null
        if ($LASTEXITCODE -ne 0) { return }
        $output = $raw -join [Environment]::NewLine
        if ($output -match '(?im)^\s*Scope:\s*User\b' -and
            $output -match ('(?im)^\s*Args:\s*"?' + [regex]::Escape($server) + '"?\s*$') -and
            $output -notmatch '(?im)^\s*Environment:\s*\S' -and
            $output -match '(?im)^\s*Command:\s*"?([^"\r\n]+)"?\s*$') {
            return $Matches[1].Trim()
        }
    }
    return 'custom'
}

function Add-MeshClient([string] $Client, [string] $Executable, [string] $RuntimePath) {
    $ErrorActionPreference = 'Continue'
    if ($Client -eq 'Codex') { & $Executable mcp add mesh -- $RuntimePath $server *> $null }
    else { & $Executable mcp add --scope user --transport stdio mesh -- $RuntimePath $server *> $null }
    if ($LASTEXITCODE -ne 0) { throw "$Client не добавил MCP (код $LASTEXITCODE)." }
}

function Set-MeshClient([string] $Client, [string] $Executable) {
    if (!$Executable) { return 'приложение не найдено' }
    $previous = Get-MeshClientCommand $Client $Executable
    if ($previous -and !(Test-ManagedRuntime $previous)) {
        Write-Warning "$Client использует другую запись mesh. Она сохранена. Проверьте команду запуска вручную."
        return 'настройки не изменены'
    }
    if (!$Uninstall -and $previous -eq $node) { return 'уже подключён' }
    if ($previous) {
        $ErrorActionPreference = 'Continue'
        if ($Client -eq 'Codex') { & $Executable mcp remove mesh *> $null }
        else { & $Executable mcp remove --scope user mesh *> $null }
        if ($LASTEXITCODE -ne 0) { throw "$Client не удалил прежнюю запись mesh." }
        $ErrorActionPreference = 'Stop'
    }
    if ($Uninstall) { return 'регистрация отсутствует или удалена' }
    try { Add-MeshClient $Client $Executable $node }
    catch {
        if ($previous) { Add-MeshClient $Client $Executable $previous }
        throw
    }
    return 'MCP подключён'
}

function Remove-SetupDirectory([string] $Path, [string] $Parent, [string] $Name) {
    if (!(Test-Path -LiteralPath $Path)) { return }
    $folder = Get-Item -LiteralPath $Path
    if (!$folder.PSIsContainer -or $folder.Parent.FullName -ne $Parent -or $folder.Name -ne $Name -or
        ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Не удалось подтвердить путь установки.'
    }
    Remove-Item -LiteralPath $folder.FullName -Recurse -Force
}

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

function Get-MeshClients {
    $codexBin = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
    $codexPaths = @(Get-ChildItem -Path (Join-Path $codexBin '*\codex.exe') -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -ExpandProperty FullName)
    $codex = Find-Executable -Names @('codex.exe', 'codex.cmd') -Paths $codexPaths
    $claude = Find-Executable -Names @('claude.exe', 'claude.cmd') `
        -Paths @((Join-Path $env:USERPROFILE '.local\bin\claude.exe'), (Join-Path $env:APPDATA 'npm\claude.cmd'))
    return @{ Codex = $codex; Claude = $claude }
}
