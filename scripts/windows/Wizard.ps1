# Windows PowerShell 5.1, STA. Keep the view and install engine in separate runspaces.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
. (Join-Path $PSScriptRoot 'Setup.ps1')

function New-MeshWindow {
    [xml] $markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Установка МЭШ MCP" Width="846" Height="585" ResizeMode="CanMinimize"
        WindowStartupLocation="CenterScreen" Background="#FFFFFF" Foreground="#0B152D"
        FontFamily="Segoe UI" FontSize="15" UseLayoutRounding="True" TextOptions.TextFormattingMode="Display">
  <Window.Resources>
    <Style TargetType="Button">
      <Setter Property="Background" Value="#F0F4FA"/>
      <Setter Property="Foreground" Value="#182944"/>
      <Setter Property="Height" Value="44"/>
      <Setter Property="Padding" Value="20,0"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="surface" Background="{TemplateBinding Background}" CornerRadius="9" Padding="{TemplateBinding Padding}">
              <ContentPresenter VerticalAlignment="Center" HorizontalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="surface" Property="Opacity" Value="0.82"/></Trigger>
              <Trigger Property="IsPressed" Value="True"><Setter TargetName="surface" Property="Opacity" Value="0.65"/></Trigger>
              <Trigger Property="IsEnabled" Value="False"><Setter TargetName="surface" Property="Opacity" Value="0.45"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style TargetType="CheckBox">
      <Setter Property="Height" Value="72"/>
      <Setter Property="Margin" Value="0,0,0,10"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="CheckBox">
            <Border x:Name="shell" Background="#F8FAFC" BorderBrush="#D9E1EC" BorderThickness="1" CornerRadius="12" Padding="17,0">
              <DockPanel VerticalAlignment="Center">
                <Border DockPanel.Dock="Right" x:Name="box" Width="22" Height="22" CornerRadius="6" Background="#DEE5EF">
                  <Path x:Name="tick" Visibility="Hidden" Stroke="White" StrokeThickness="2" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M5,11 L9,15 L17,7"/>
                </Border>
                <ContentPresenter VerticalAlignment="Center"/>
              </DockPanel>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsChecked" Value="True">
                <Setter TargetName="tick" Property="Visibility" Value="Visible"/>
                <Setter TargetName="box" Property="Background" Value="#097562"/>
                <Setter TargetName="shell" Property="Background" Value="#F0FCF9"/>
                <Setter TargetName="shell" Property="BorderBrush" Value="#83D3C4"/>
              </Trigger>
              <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="shell" Property="BorderBrush" Value="#097562"/></Trigger>
              <Trigger Property="IsEnabled" Value="False"><Setter Property="Cursor" Value="Arrow"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="Hint" TargetType="TextBlock">
      <Setter Property="Foreground" Value="#475976"/>
      <Setter Property="TextWrapping" Value="Wrap"/>
      <Setter Property="LineHeight" Value="22"/>
    </Style>
  </Window.Resources>
  <ScrollViewer HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto">
    <Grid Width="828" MinHeight="515">
      <Grid.ColumnDefinitions><ColumnDefinition Width="245"/><ColumnDefinition Width="*"/></Grid.ColumnDefinitions>
      <Grid Background="#0B152D" ClipToBounds="True">
        <StackPanel Margin="30,35,0,0">
          <StackPanel Orientation="Horizontal">
            <Border Width="39" Height="39" CornerRadius="10" Background="#70EFD1">
              <Viewbox><Canvas Width="100" Height="100">
                <Path Data="M21 71V30L50 57L79 30V71" Stroke="#101C37" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeThickness="10"/>
              </Canvas></Viewbox>
            </Border>
            <TextBlock Text="МЭШ MCP" FontSize="22" FontWeight="Bold" Margin="12,0,0,1" VerticalAlignment="Center" Foreground="White"/>
          </StackPanel>
          <StackPanel Name="Steps" Margin="0,42,0,0"/>
        </StackPanel>
        <Canvas VerticalAlignment="Bottom" Height="161" IsHitTestVisible="False">
          <Path Stroke="#223958" StrokeThickness="1" Data="M-65 102L320 -50 M-65 127L320 -25 M-65 152L320 0 M-65 177L320 25 M-65 202L320 50 M-65 227L320 75 M-65 252L320 100 M-65 277L320 125 M-65 -20L320 132 M-65 5L320 157 M-65 30L320 182 M-65 55L320 207 M-65 80L320 232 M-65 105L320 257 M-65 130L320 282"/>
          <Path Fill="#152D50" Stroke="#5477A7" StrokeThickness="1.5" StrokeLineJoin="Round" Data="M78 80L177 41L276 80L177 119Z M78 80V91L177 130L276 91V80L177 119Z M177 119V130"/>
          <Path Fill="#1F4460" Stroke="#72CFC5" StrokeThickness="1.5" StrokeLineJoin="Round" Data="M78 56L177 17L276 56L177 95Z M78 56V67L177 106L276 67V56L177 95Z M177 95V106"/>
          <Path Fill="#127C78" Stroke="#70EFD1" StrokeThickness="1.5" StrokeLineJoin="Round" Data="M78 32V43L177 82L276 43V32L177 71Z M177 71V82"/>
          <Path Fill="#70EFD1" Stroke="#70EFD1" StrokeThickness="1.5" Data="M78 32L177 -7L276 32L177 71Z"/>
          <Path Stroke="#0B364A" StrokeThickness="6" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M173 52L139 32H179V11L213 30"/>
        </Canvas>
        <TextBlock Name="Version" HorizontalAlignment="Left" Background="#0B152D" Padding="6,2" Foreground="#B4C4DB" FontSize="13" VerticalAlignment="Bottom" Margin="24,0,0,22"/>
      </Grid>
      <Grid Grid.Column="1" Margin="40,34,40,28">
        <Grid.RowDefinitions>
          <RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>
        <StackPanel>
          <TextBlock Name="Eyebrow" Foreground="#087460" FontWeight="SemiBold" FontSize="13"/>
          <TextBlock Name="Heading" FontWeight="SemiBold" FontSize="30" Margin="0,7,0,9" TextWrapping="Wrap"/>
          <TextBlock Name="Subtitle" Style="{StaticResource Hint}"/>
        </StackPanel>
        <Grid Grid.Row="1" Margin="0,23,0,20">
          <StackPanel Name="Clients">
            <CheckBox Name="Codex" AutomationProperties.Name="Подключить Codex">
              <StackPanel Orientation="Horizontal">
                <Border Background="#10203C" Width="39" Height="39" CornerRadius="10">
                  <Path Stroke="#70EFD1" StrokeThickness="2.4" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M11,13L17,19L11,25 M20,25H28"/>
                </Border>
                <StackPanel Margin="14,0,0,0">
                  <TextBlock FontSize="17" Text="Codex" FontWeight="SemiBold"/>
                  <TextBlock Name="CodexStatus" FontSize="14" Foreground="#455872"/>
                </StackPanel>
              </StackPanel>
            </CheckBox>
            <CheckBox Name="Claude" AutomationProperties.Name="Подключить Claude Code">
              <StackPanel Orientation="Horizontal">
                <Border Background="#10203C" Width="39" Height="39" CornerRadius="10">
                  <Path Stroke="#70EFD1" StrokeThickness="2.3" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M14,14L9,20L14,26 M25,14L30,20L25,26 M22,11L17,29"/>
                </Border>
                <StackPanel Margin="14,0,0,0">
                  <TextBlock FontSize="17" Text="Claude Code" FontWeight="SemiBold"/>
                  <TextBlock Name="ClaudeStatus" FontSize="14" Foreground="#455872"/>
                </StackPanel>
              </StackPanel>
            </CheckBox>
            <TextBlock Name="ClientHint" Style="{StaticResource Hint}" FontSize="14" Margin="0,6,0,0"/>
          </StackPanel>
          <StackPanel Name="Install" VerticalAlignment="Center">
            <DockPanel>
              <TextBlock Name="Percent" DockPanel.Dock="Right" Foreground="#087460" FontWeight="SemiBold"/>
              <TextBlock Name="Action" FontWeight="SemiBold" FontSize="17"/>
            </DockPanel>
            <ProgressBar Name="Bar" Height="9" Margin="0,17,0,22" BorderThickness="0" Background="#E2ECF0" Foreground="#09947D" AutomationProperties.Name="Ход установки"/>
            <TextBlock Style="{StaticResource Hint}" Text="Не закрывайте окно до завершения установки."/>
          </StackPanel>
          <StackPanel Name="Chrome">
            <TextBlock Name="Guide" Style="{StaticResource Hint}" Foreground="#142645"/>
            <Border Background="#F0F4FA" Padding="15,12" CornerRadius="9" Margin="0,15,0,12">
              <TextBox Name="Location" IsReadOnly="True" Background="Transparent" BorderThickness="0" TextWrapping="Wrap" FontSize="14" FontFamily="Consolas" AutomationProperties.Name="Папка расширения"/>
            </Border>
            <Button Name="Copy" Content="Скопировать путь" HorizontalAlignment="Left" Height="38" FontSize="14"/>
            <TextBlock Name="Status" TextWrapping="Wrap" Margin="0,17,0,0" FontWeight="SemiBold" Foreground="#087460"/>
          </StackPanel>
          <StackPanel Name="Ready">
            <Border Background="#EDFBF7" CornerRadius="12" Padding="18">
              <StackPanel>
                <TextBlock FontWeight="SemiBold" Foreground="#096A5C" Text="Сервер и расширение подключены"/>
                <TextBlock Name="Summary" TextWrapping="Wrap" Margin="0,8,0,0"/>
              </StackPanel>
            </Border>
            <TextBlock Text="Первый запрос" FontWeight="SemiBold" Margin="0,22,0,6"/>
            <TextBlock Text="«Что задали на завтра в МЭШ?»" FontSize="19"/>
          </StackPanel>
          <TextBox Name="Failure" IsReadOnly="True" Background="#FFF4EF" BorderThickness="0" Foreground="#8B3122" Padding="14" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" MaxHeight="180" VerticalAlignment="Top" AutomationProperties.Name="Диагностика"/>
        </Grid>
        <Border Grid.Row="2" BorderThickness="0,1,0,0" BorderBrush="#DEE5EF" Padding="0,22,0,0">
          <DockPanel>
            <Button Name="Next" DockPanel.Dock="Right" Background="#10203C" Foreground="White" IsDefault="True"/>
            <Button Name="Cancel" HorizontalAlignment="Left" Background="Transparent" Padding="0,0" Foreground="#485B78"/>
          </DockPanel>
        </Border>
      </Grid>
    </Grid>
  </ScrollViewer>
</Window>
'@
    $reader = New-Object System.Xml.XmlNodeReader $markup
    try { return [Windows.Markup.XamlReader]::Load($reader) }
    finally { $reader.Dispose() }
}

function Set-WizardPage([string]$Page) {
    $ui.Page = $Page
    $ui.Cancel.Content = 'Отмена'
    switch ($Page) {
        Clients {
            $step = 1
            $ui.Heading.Text = 'Куда подключить МЭШ?'
            $ui.Subtitle.Text = 'Выберите приложения, в которых хотите видеть расписание, домашние задания и тесты.'
            $ui.Next.Content = if ($ui.Upgrade) { 'Обновить' } else { 'Установить' }
        }
        Install {
            $step = 2
            $ui.Heading.Text = 'Устанавливаем МЭШ MCP'
            $ui.Subtitle.Text = 'Подготовим сервер и расширение, затем подключим выбранные приложения.'
            $ui.Bar.Value = 0
            $ui.Percent.Text = '0 %'
            $ui.Action.Text = 'Начинаем установку'
        }
        Chrome {
            $step = 3
            $ui.Heading.Text = 'Подключите расширение'
            $ui.Subtitle.Text = 'Откройте chrome://extensions в профиле Chrome, где вы вошли в МЭШ.'
            $ui.Guide.Text = 'Включите «Режим разработчика». Нажмите «Загрузить распакованное расширение» и вставьте путь к папке.'
            if ($ui.Upgrade) { $ui.Guide.Text = 'Нажмите ↻ на карточке «МЭШ MCP». Если карточки нет, включите «Режим разработчика» и загрузите распакованное расширение из этой папки.' }
            $ui.Status.Text = 'Ожидаем подключения расширения…'
            $ui.Next.Content = 'Открыть Chrome'
            $ui.Cancel.Content = 'Закончить позже'
            $ui.CheckAt = [datetime]::MinValue
        }
        Ready {
            $step = 4
            $ui.Heading.Text = 'МЭШ подключена'
            $ui.Subtitle.Text = if (@($ui.Results.Values) -match 'подключён') {
                'Перезапустите выбранное приложение и откройте новый чат. Убедитесь, что в Chrome выполнен вход в МЭШ.'
            } else {
                'Чтобы подключить приложение, проверьте его настройки MCP и запустите Install.cmd ещё раз.'
            }
            $summary = foreach ($client in 'Codex','Claude') {
                $label = if ($client -eq 'Claude') { 'Claude Code' } else { $client }
                $value = if ($ui.Results[$client]) { $ui.Results[$client] } else { 'пропущено' }
                "$label — $value"
            }
            $ui.Summary.Text = $summary -join [Environment]::NewLine
            $ui.Next.Content = 'Готово'
            $ui.Cancel.Content = 'Скопировать запрос'
        }
        Failure {
            $step = 2
            $ui.Heading.Text = 'Установка прервана'
            $ui.Subtitle.Text = 'После устранения ошибки можно вернуться к выбору приложений и повторить установку.'
            $ui.Next.Content = 'К выбору приложений'
            $ui.Cancel.Content = 'Закрыть'
        }
    }
    foreach ($name in 'Clients','Install','Chrome','Ready','Failure') {
        $ui[$name].Visibility = if ($Page -eq $name) { 'Visible' } else { 'Collapsed' }
    }
    $ui.Next.Visibility = $ui.Cancel.Visibility = if ($Page -eq 'Install') { 'Hidden' } else { 'Visible' }
    $ui.Eyebrow.Text = if ($Page -eq 'Failure') { 'ДИАГНОСТИКА' } else { "ШАГ 0$step   /   04" }
    for ($i=1; $i -le 4; $i++) {
        $marker = $ui["Marker$i"]
        $marker.Background = if ($step -eq $i) { '#70EFD1' } else { '#1C2D49' }
        $marker.Child.Text = if ($i -lt $step) { '✓' } else { "$i" }
        $marker.Child.Foreground = if ($i -eq $step) { '#0B152D' } elseif ($i -lt $step) { '#70EFD1' } else { '#C0CCDE' }
        $ui["Label$i"].Foreground = if ($i -eq $step) { 'White' } else { '#B4C4DB' }
    }
    $ui.Next.IsDefault = $Page -ne 'Chrome'
}

function Initialize-MeshWizard([string]$Version, [hashtable]$Clients, [string]$Extension, [bool]$Upgrade) {
    $ui.Window = New-MeshWindow
    $ui.Upgrade = $Upgrade
    $ui.Expected = $Version
    $ui.Results = @{}
    foreach ($name in ('Steps Version Eyebrow Heading Subtitle Clients Codex Claude CodexStatus ClaudeStatus ClientHint Install Action Bar Percent Chrome Guide Location Copy Status Ready Summary Failure Next Cancel' -split ' ')) {
        $ui[$name] = $ui.Window.FindName($name)
    }
    $ui.Window.MaxWidth = [Windows.SystemParameters]::WorkArea.Width
    $ui.Window.MaxHeight = [Windows.SystemParameters]::WorkArea.Height
    $ui.Version.Text = "v$Version   ·   x64"
    $ui.Location.Text = $Extension
    $i = 0
    foreach ($title in 'Приложения','Установка','Google Chrome','Проверка') {
        $i++
        $row = New-Object Windows.Controls.StackPanel -Property @{ Orientation = 'Horizontal'; Margin = '0,0,0,18' }
        $mark = New-Object Windows.Controls.Border -Property @{ Width = 30; Height = 30; CornerRadius = '15' }
        $mark.Child = New-Object Windows.Controls.TextBlock -Property @{ HorizontalAlignment = 'Center'; VerticalAlignment = 'Center'; FontWeight = 'SemiBold'; FontSize = 14 }
        $label = New-Object Windows.Controls.TextBlock -Property @{ Text = $title; VerticalAlignment = 'Center'; FontWeight = 'SemiBold'; Margin = '13,0,0,0' }
        $null = $row.Children.Add($mark)
        $null = $row.Children.Add($label)
        $null = $ui.Steps.Children.Add($row)
        $ui["Marker$i"] = $mark
        $ui["Label$i"] = $label
    }
    foreach ($client in 'Codex','Claude') {
        $ui[$client].IsEnabled = $ui[$client].IsChecked = [bool]$Clients[$client]
        $ui["$($client)Status"].Text = if ($Clients[$client]) { 'Приложение найдено' } else { 'Не найдено на этом компьютере' }
    }
    $ui.ClientHint.Text = if ($Clients.Codex -or $Clients.Claude) {
        'Локальный сервер будет запускаться при входе в Windows. Установка доступна только в вашей учётной записи.'
    } else {
        'Можно установить сервер с автозапуском сейчас. После установки Codex или Claude Code запустите Install.cmd повторно.'
    }
    Set-WizardPage Clients
}

function Start-WizardInstall([string]$InstallRoot, [switch]$SkipStartup) {
    Set-WizardPage Install
    $ui.Results = @{}
    $ui.Queue = New-Object 'Collections.Concurrent.ConcurrentQueue[object]'
    $ui.Job = [PowerShell]::Create()
    $null = $ui.Job.AddCommand((Join-Path $PSScriptRoot 'Install.ps1')).AddParameter('SkipBrowser').AddParameter(
        'SkipCodex', !$ui.Codex.IsChecked).AddParameter('SkipClaude', !$ui.Claude.IsChecked).AddParameter('ProgressQueue', $ui.Queue)
    if ($InstallRoot) { $null = $ui.Job.AddParameter('InstallRoot', $InstallRoot) }
    if ($SkipStartup) { $null = $ui.Job.AddParameter('SkipStartup') }
    $ui.Pending = $ui.Job.BeginInvoke()
}

function Update-WizardInstall {
    $done = $ui.Pending.IsCompleted
    $item = $null
    while ($ui.Queue.TryDequeue([ref]$item)) {
        if ($item.Client) { $ui.Results[$item.Client] = $item.Result }
        else {
            $ui.Bar.Value = $item.Percent
            $ui.Percent.Text = "$($item.Percent) %"
            $ui.Action.Text = $item.Label
        }
    }
    if (!$done) { return }
    try {
        $null = $ui.Job.EndInvoke($ui.Pending)
        # Suppressed probes for optional executables can set HadErrors even when registration succeeds.
        if ($ui.Bar.Value -ne 100) { throw 'Установка не подтвердила завершение.' }
        Set-WizardPage Chrome
    } catch {
        $ui.Failure.Text = (@($_.Exception.GetBaseException().Message) + @($ui.Job.Streams.Warning)) -join [Environment]::NewLine
        Set-WizardPage Failure
    } finally {
        $ui.Job.Dispose()
        $ui.Job = $null
    }
}

function Update-WizardConnection {
    if (!$ui.Job) {
        if ([datetime]::Now -lt $ui.CheckAt) { return }
        $ui.Job = [PowerShell]::Create()
        $null = $ui.Job.AddScript({
            param($Setup, $Folder)
            $ErrorActionPreference = 'Stop'
            . $Setup
            $token = (Get-Content -Raw -LiteralPath (Join-Path $Folder 'connection.json') | ConvertFrom-Json).token
            Get-BridgeStatus
        }).AddArgument((Join-Path $PSScriptRoot 'Setup.ps1')).AddArgument($ui.Location.Text)
        $ui.Pending = $ui.Job.BeginInvoke()
        return
    }
    if (!$ui.Pending.IsCompleted) { return }
    try {
        $status = $ui.Job.EndInvoke($ui.Pending) | Select-Object -First 1
        if ($status.protocol -ne 1 -or $status.version -ne $ui.Expected) { throw 'Unexpected bridge' }
        if (!$status.browserConnected) { $ui.Status.Text = 'Сервер работает. Ожидаем расширение…' }
        elseif ($status.extensionVersion -ne $ui.Expected) { $ui.Status.Text = 'Нажмите ↻ на карточке «МЭШ MCP» в Chrome.' }
        else { Set-WizardPage Ready }
    } catch {
        $ui.Status.Text = 'Сервер не отвечает. Проверьте порт 48237 и повторите установку.'
    } finally {
        $ui.Job.Dispose()
        $ui.Job = $null
        $ui.CheckAt = [datetime]::Now.AddSeconds(2)
    }
}

function Show-MeshWizard {
    $manifestPath = Join-Path $PSScriptRoot 'payload\app\extension\manifest.json'
    if (!(Test-Path -LiteralPath $manifestPath)) { throw 'Распакуйте ZIP целиком и запустите Install.cmd из распакованной папки.' }
    $manifest = Get-Content -Raw -LiteralPath $manifestPath -Encoding UTF8 | ConvertFrom-Json
    $extension = Join-Path $env:LOCALAPPDATA 'MeshMcp\app\extension'
    Initialize-MeshWizard $manifest.version (Get-MeshClients) $extension (Test-Path -LiteralPath (Join-Path $extension 'manifest.json'))
    $ui.Window.Icon = [Windows.Media.Imaging.BitmapImage]::new([uri](Join-Path $PSScriptRoot 'payload\app\extension\icons\icon32.png'))
    $timer = New-Object Windows.Threading.DispatcherTimer
    $timer.Interval = [timespan]::FromMilliseconds(125)
    $timer.Add_Tick({
        if ($ui.Page -eq 'Install') { Update-WizardInstall }
        elseif ($ui.Page -eq 'Chrome') { Update-WizardConnection }
    })
    $ui.Window.Add_Closing({ param($sender,$eventArgs) $eventArgs.Cancel = $ui.Page -eq 'Install' })
    $ui.Copy.Add_Click({
        try { [Windows.Clipboard]::SetText($ui.Location.Text); $ui.Copy.Content = 'Путь скопирован' }
        catch { $ui.Location.SelectAll(); $null = $ui.Location.Focus(); $ui.Copy.Content = 'Нажмите Ctrl+C' }
    })
    $ui.Cancel.Add_Click({
        if ($ui.Page -eq 'Ready') {
            try { [Windows.Clipboard]::SetText('Что задали на завтра в МЭШ?'); $ui.Cancel.Content = 'Запрос скопирован' }
            catch { $ui.Cancel.Content = 'Повторить копирование' }
        } else { $ui.Window.Close() }
    })
    $ui.Next.Add_Click({
        switch ($ui.Page) {
            Clients { Start-WizardInstall }
            Chrome {
                $paths = @($env:ProgramFiles, [Environment]::GetEnvironmentVariable('ProgramFiles(x86)'), $env:LOCALAPPDATA) |
                    Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' }
                try { Start-Process -FilePath (Find-Executable @('chrome.exe') $paths) -ArgumentList 'chrome://extensions' }
                catch { $null = [Windows.MessageBox]::Show($ui.Window,'Откройте chrome://extensions в Google Chrome вручную.','МЭШ MCP') }
            }
            Ready { $ui.Window.Close() }
            Failure { Set-WizardPage Clients }
        }
    })
    $timer.Start()
    try { $null = $ui.Window.ShowDialog() }
    finally {
        $timer.Stop()
        if ($ui.Job) { $ui.Job.Dispose() }
    }
}

$ui = @{}
if ($MyInvocation.InvocationName -ne '.') {
    try { Show-MeshWizard }
    catch {
        $null = [Windows.MessageBox]::Show($_.Exception.GetBaseException().Message, 'Установка МЭШ MCP', 'OK', 'Error')
        exit 1
    }
}
