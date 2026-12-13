$ErrorActionPreference = 'Stop'
$folder = & node (Join-Path $PSScriptRoot 'build-store.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Failed to prepare store build.' }
$payload = Join-Path $folder 'extension'
$version = (Get-Content -LiteralPath (Join-Path $payload 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$zip = Join-Path $folder "mesh-mcp-store-$version.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($payload, $zip)
Write-Output $zip
