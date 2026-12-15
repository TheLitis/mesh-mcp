param(
    [string] $OutputDirectory,
    [ValidatePattern('^[0-9a-fA-F]{40}$')] [string] $SigningThumbprint,
    [string] $TimestampServer,
    [ValidateSet('CurrentUser','LocalMachine')] [string] $SigningStore = 'CurrentUser'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Signing is opt-in. Reject partial settings before touching any existing release.
$sign = $PSBoundParameters.ContainsKey('SigningThumbprint') -or
    $PSBoundParameters.ContainsKey('SigningStore') -or $PSBoundParameters.ContainsKey('TimestampServer')
if ($sign) {
    if (!$SigningThumbprint -or !$TimestampServer) {
        throw 'Authenticode requires both -SigningThumbprint and -TimestampServer.'
    }
    $tsa = [uri]$TimestampServer
    if (!$tsa.IsAbsoluteUri -or $tsa.Scheme -notin @('http','https') -or !$tsa.Host -or $tsa.UserInfo -or $tsa.Fragment) {
        throw 'Specify an absolute HTTP or HTTPS RFC 3161 timestamp URL without credentials or a fragment.'
    }
    $cert = Get-ChildItem -LiteralPath "Cert:\$SigningStore\My" -CodeSigningCert |
        Where-Object { $_.Thumbprint -eq $SigningThumbprint }
    if (!$cert -or !$cert.HasPrivateKey) {
        throw "Code signing certificate with a private key not found in $SigningStore\My."
    }
    $now = Get-Date
    if ($cert.NotBefore -gt $now -or $cert.NotAfter -le $now -or !$cert.Verify()) {
        throw 'The selected code signing certificate is not valid or its trust chain cannot be verified.'
    }
    $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    $signTool = Get-ChildItem -Path "$sdk\*\x64\signtool.exe" -File -ErrorAction SilentlyContinue |
        Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
    if (!$signTool) { throw 'Install Windows SDK Signing Tools for Desktop Apps (x64).' }
}

function Set-MeshScriptSignature([string] $Path) {
    $storeArgs = @('/s','My')
    if ($SigningStore -eq 'LocalMachine') { $storeArgs += '/sm' }
    # /sha1 selects the certificate by thumbprint. Both digests use SHA-256.
    & $signTool sign @storeArgs /sha1 $SigningThumbprint /fd SHA256 /tr $tsa.AbsoluteUri /td SHA256 $Path | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Signing or timestamping failed for $Path." }
    & $signTool verify /pa /tw $Path | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Signature verification failed for $Path." }
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $SigningThumbprint -or
        !$signature.TimeStamperCertificate) {
        throw "Unexpected signer or missing timestamp for $Path."
    }
}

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
    foreach ($file in @('Install.cmd','horizon.png','Wizard.ps1', 'Install.ps1','Uninstall.cmd','Setup.ps1','Pair.cmd','AutoUpdate.cmd')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $stage
    }
    foreach ($file in @('package.json','package-lock.json','README.md','CHANGELOG.md','ROADMAP.md','LICENSE','CONTRIBUTING.md','SECURITY.md','PRIVACY.md')) {
        Copy-Item -LiteralPath (Join-Path $repo $file) -Destination $app
    }
    Copy-Item -LiteralPath (Join-Path $repo 'src') -Destination $app -Recurse
    Copy-Item -LiteralPath (Join-Path $repo 'docs') -Destination $app -Recurse
    $extRoot = Join-Path $repo 'extension'
    foreach ($js in Get-ChildItem -LiteralPath $extRoot -Recurse -File -Filter '*.js') {
        $dest = Join-Path $extension $js.FullName.Substring($extRoot.Length + 1)
        New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
        Copy-Item -LiteralPath $js.FullName -Destination $dest
    }
    foreach ($file in @('manifest.json','sky.png','horizon.png','popup.html','popup.css')) {
        Copy-Item -LiteralPath (Join-Path $repo "extension\$file") -Destination $extension
    }
    $icons = New-Item -ItemType Directory -Path (Join-Path $extension 'icons')
    Copy-Item -LiteralPath (Join-Path $repo "extension\icons\brand.png") -Destination $icons.FullName
    foreach ($size in @(16,32,48,128)) {
        Copy-Item -LiteralPath (Join-Path $repo "extension\icons\icon$size.png") -Destination $icons.FullName
    }
    foreach ($file in @('install-background-bridge.ps1','start-bridge.vbs')) {
        Copy-Item -LiteralPath (Join-Path $repo "scripts\$file") -Destination $scripts
    }

    foreach ($file in @('Update.ps1','update.mjs','Setup.ps1','release-key.asc')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $scripts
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

    if ($sign) {
        foreach ($script in @('Wizard.ps1', 'Install.ps1', 'Setup.ps1', 'payload\app\scripts\install-background-bridge.ps1',
                'payload\app\scripts\Update.ps1','payload\app\scripts\Setup.ps1','payload\app\scripts\start-bridge.vbs')) {
            Set-MeshScriptSignature (Join-Path $stage $script)
        }
    }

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
