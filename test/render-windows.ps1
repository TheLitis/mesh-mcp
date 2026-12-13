param([string]$OutputDirectory = 'output/gui-review')
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\scripts\windows\Wizard.ps1')
$out = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
$version = (Get-Content (Join-Path $PSScriptRoot '..\package.json') -Raw | ConvertFrom-Json).version
$ui = @{}
Initialize-MeshWizard $version @{ Codex = 'codex'; Claude = 'claude' } 'C:\Users\Student\AppData\Local\MeshMcp\app\extension' $false
$ui.Results = @{ Codex = 'MCP подключён'; Claude = 'MCP подключён' }
$ui.Failure.Text = 'Мост занят или не подтвердил запуск. Завершите операции в МЭШ и повторите.'
$surface = $ui.Window.Content
$ui.Window.Content = $null
$surface.Resources = $ui.Window.Resources
$surface.Background = 'White'
$surface.FontFamily = 'Segoe UI'
$surface.FontSize = 15
$surface.Foreground = '#0B152D'
$surface.UseLayoutRounding = $true
foreach ($stage in 'Clients','Install','Chrome','Ready','Failure') {
    Set-WizardPage $stage
    if ($stage -eq 'Install') {
        $ui.Percent.Text = '46 %'
        $ui.Bar.Value = 46
        $ui.Action.Text = 'Проверяем Node.js и зависимости'
    }
    $surface.Measure([Windows.Size]::new(828,535))
    $surface.Arrange([Windows.Rect]::new(0,0,828,535))
    $surface.UpdateLayout()
    $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new(1656,1070,192,192,[Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($surface)
    $encoder = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $stream = [IO.File]::Create((Join-Path $out ($stage.ToLowerInvariant()+'.png')))
    try { $encoder.Save($stream) } finally { $stream.Dispose() }
    if ($surface.ScrollableWidth -gt 0 -or $surface.ScrollableHeight -gt 0) { throw "$stage overflow" }
}
