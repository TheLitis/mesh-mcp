param([string]$OutputDirectory = 'output/gui-review')
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\scripts\windows\Wizard.ps1')
$out = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
$version = (Get-Content (Join-Path $PSScriptRoot '..\package.json') -Raw | ConvertFrom-Json).version
$ui = @{}
Initialize-MeshWizard $version @{ Codex = 'codex'; Claude = 'claude' } 'C:\Users\Student\AppData\Local\MeshMcp\app\extension' $false (Join-Path $PSScriptRoot '..\extension\icons\brand.png')
$ui.Results = @{ Codex = 'MCP подключён'; Claude = 'MCP подключён' }
$ui.Failure.Text = 'Мост занят или не подтвердил запуск. Завершите операции в МЭШ и повторите.'
$surface = $ui.Window.Content
$ui.Window.Content = $null
$surface.Resources = $ui.Window.Resources
$surface.Background = 'White'
$surface.FontFamily = 'Segoe UI'
$surface.FontSize = 15
$surface.Foreground = $ui.Window.Foreground
[Windows.Media.TextOptions]::SetTextFormattingMode($surface, 'Display')
$surface.UseLayoutRounding = $true
foreach ($stage in 'Clients','Install','Chrome','Ready','Failure') {
    Set-WizardPage $stage
    if ($stage -eq 'Install') {
        Set-WizardProgress 46
        $ui.Action.Text = 'Проверяем Node.js и зависимости'
    }
    $surface.Measure([Windows.Size]::new(828,550))
    $surface.Arrange([Windows.Rect]::new(0,0,828,550))
    $surface.UpdateLayout()
    $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new(1656,1100,192,192,[Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($surface)
    $encoder = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $stream = [IO.File]::Create((Join-Path $out ($stage.ToLowerInvariant()+'.png')))
    try { $encoder.Save($stream) } finally { $stream.Dispose() }
    if ($surface.ScrollableWidth -gt 0 -or $surface.ScrollableHeight -gt 0) { throw "$stage overflow" }
    if ($ui.Route.HasAnimatedProperties -or $ui.PagePanel.Opacity -ne 1) { throw "$stage needs motion to finish" }
}

# Exercise the same handlers as a visible window, without installing anything.
# Rapid changes deliberately interrupt the animation while keeping all controls usable.
Set-WizardPage Clients
$ui.Window.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.FrameworkElement]::LoadedEvent))
$motion = [Windows.SystemParameters]::ClientAreaAnimation -and ![Windows.SystemParameters]::HighContrast
if ($ui.RightWing.HasAnimatedProperties -ne $motion) { throw 'Unexpected wing animation' }
$ui.Codex.IsChecked = $false
$ui.Codex.IsChecked = $true
$knob = $ui.Codex.Template.FindName('knob', $ui.Codex)
if (!$ui.Codex.IsChecked -or $knob.RenderTransform.HasAnimatedProperties -ne $motion) { throw 'Switch animation failed' }
Set-WizardPage Install
Set-WizardProgress 25
Set-WizardProgress 100
if ($ui.Bar.Value -ne 100 -or $ui.Percent.Text -ne '100 %') { throw 'Motion delayed completion' }
Set-WizardPage Failure
Set-WizardPage Clients
Set-WizardPage Install
Set-WizardPage Chrome
Set-WizardPage Ready
if ($ui.Success.RenderTransform.HasAnimatedProperties -ne $motion -or $ui.Ready.Visibility -ne 'Visible') {
    throw 'Confirmation failed'
}
