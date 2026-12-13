param([string] $OutputDirectory)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
if (!$OutputDirectory) { $OutputDirectory = Join-Path $repo 'output\release' }
$out = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
$version = (Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $repo 'package.json') | ConvertFrom-Json).version
$manifest = Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $repo 'extension\manifest.json') | ConvertFrom-Json
if ($manifest.version -ne $version) { throw 'The Chrome manifest and package versions must match.' }

$nodeVersion = '24.24.0'
$nodeDistribution = "node-v$nodeVersion-win-x64"
$nodeZip = Join-Path $out "$nodeDistribution.zip"
# From the upstream Node.js release checksums for the official Windows x64 archive.
$nodeSha256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
if (!(Test-Path -LiteralPath $nodeZip -PathType Leaf) -or
    (Get-FileHash -LiteralPath $nodeZip).Hash -ne $nodeSha256) {
    Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$nodeVersion/$nodeDistribution.zip" -OutFile $nodeZip
    if ((Get-FileHash -LiteralPath $nodeZip).Hash -ne $nodeSha256) { throw 'Unexpected checksum for the Node.js archive.' }
}

$buildName = 'build-' + [guid]::NewGuid().ToString('N')
$build = Join-Path $out $buildName
try {
    $stage = Join-Path $build 'stage'
    $app = Join-Path $stage 'payload\app'
    $scripts = Join-Path $app 'scripts'
    $extension = Join-Path $app 'extension'
    $runtime = Join-Path $stage "payload\runtime\node-v$nodeVersion"
    New-Item -ItemType Directory -Force -Path $scripts, $extension, $runtime | Out-Null
    foreach ($file in @('Install.cmd','Install.ps1','Uninstall.cmd','Setup.ps1')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $stage
    }
    foreach ($file in @('package.json','package-lock.json','README.md','LICENSE','CONTRIBUTING.md','SECURITY.md')) {
        Copy-Item -LiteralPath (Join-Path $repo $file) -Destination $app
    }
    if (Test-Path -LiteralPath (Join-Path $repo 'CHANGELOG.md')) {
        Copy-Item -LiteralPath (Join-Path $repo 'CHANGELOG.md') -Destination $app
    }
    Copy-Item -LiteralPath (Join-Path $repo 'src') -Destination $app -Recurse
    Copy-Item -LiteralPath (Join-Path $repo 'docs') -Destination $app -Recurse
    foreach ($file in @('manifest.json','worker.js','dom.js','launch.js','assessment.js','media.js')) {
        Copy-Item -LiteralPath (Join-Path $repo "extension\$file") -Destination $extension
    }
    foreach ($file in @('install-background-bridge.ps1','start-bridge.vbs')) {
        Copy-Item -LiteralPath (Join-Path $repo "scripts\$file") -Destination $scripts
    }

    $nodeArchive = [IO.Compression.ZipFile]::OpenRead($nodeZip)
    try {
        foreach ($file in @('node.exe','LICENSE')) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($nodeArchive.GetEntry("$nodeDistribution/$file"), (Join-Path $runtime $file))
        }
    } finally {
        $nodeArchive.Dispose()
    }
    & npm.cmd ci --prefix $app --omit=dev --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the locked production dependencies.' }

    $zipName = "Mesh-MCP-$version-win-x64.zip"
    $zip = Join-Path $out $zipName
    $temporaryZip = Join-Path $build $zipName
    $archive = [IO.Compression.ZipFile]::Open($temporaryZip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in (Get-ChildItem -LiteralPath $stage -Recurse -File)) {
            $entry = $file.FullName.Substring($stage.Length + 1).Replace('\', '/')
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $entry)
        }
    } finally {
        $archive.Dispose()
    }
    Move-Item -LiteralPath $temporaryZip -Destination $zip -Force
    $hash = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
    Set-Content -Encoding ascii -LiteralPath "$zip.sha256" -Value "$hash  $zipName"
    Write-Output $zip
} finally {
    if (Test-Path -LiteralPath $build) {
        $temporary = Get-Item -LiteralPath $build
        if ($temporary.Parent.FullName -eq $out -and $temporary.Name -eq $buildName -and
            !($temporary.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            Remove-Item -LiteralPath $temporary.FullName -Recurse -Force
        }
    }
}
