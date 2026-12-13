# Windows PowerShell 5.1, STA. Keep the view and install engine in separate runspaces.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
. (Join-Path $PSScriptRoot 'Setup.ps1')

function New-MeshWindow {
    [xml] $markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Установка МЭШ mcp" Width="846" Height="600" ResizeMode="CanMinimize"
        WindowStartupLocation="CenterScreen" Background="White" Foreground="#0B1936"
        FontFamily="Segoe UI" FontSize="15" UseLayoutRounding="True" TextOptions.TextFormattingMode="Display">
  <Window.Resources>
    <Style x:Key="Hint" TargetType="TextBlock">
      <Setter Property="Foreground" Value="#53647C"/>
      <Setter Property="TextWrapping" Value="Wrap"/>
      <Setter Property="LineHeight" Value="22"/>
    </Style>
    <Style x:Key="FocusRing">
      <Setter Property="Control.Template">
        <Setter.Value>
          <ControlTemplate>
            <Border BorderBrush="#173B95" BorderThickness="2" Margin="-4" CornerRadius="15"/>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style TargetType="Button">
      <Setter Property="Background" Value="#EEF2F9"/>
      <Setter Property="Foreground" Value="#243858"/>
      <Setter Property="Height" Value="46"/>
      <Setter Property="Padding" Value="20,0"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="FocusVisualStyle" Value="{StaticResource FocusRing}"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Grid>
              <Border Background="{TemplateBinding Background}" CornerRadius="11"/>
              <Border x:Name="tint" Background="#17032062" Opacity="0" CornerRadius="11"/>
              <Border x:Name="press" Background="#20032062" Opacity="0" CornerRadius="11"/>
              <StackPanel Orientation="Horizontal" HorizontalAlignment="Center" VerticalAlignment="Center" Margin="{TemplateBinding Padding}">
                <ContentPresenter VerticalAlignment="Center"/>
                <Path x:Name="glyph" Stroke="{TemplateBinding Foreground}" StrokeThickness="1.8"
                      StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round"
                      Data="{Binding Tag, RelativeSource={RelativeSource TemplatedParent}}" Margin="12,0,0,0" Width="18" Height="18"/>
              </StackPanel>
            </Grid>
            <ControlTemplate.Triggers>
              <Trigger Property="Tag" Value="{x:Null}"><Setter TargetName="glyph" Property="Visibility" Value="Collapsed"/></Trigger>
              <Trigger Property="IsPressed" Value="True"><Setter TargetName="press" Property="Opacity" Value="1"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style TargetType="CheckBox">
      <Setter Property="Height" Value="92"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="FocusVisualStyle" Value="{StaticResource FocusRing}"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="CheckBox">
            <Border x:Name="shell" Background="White" BorderBrush="#D4DDEB" BorderThickness="1" CornerRadius="15" Padding="19,0">
              <DockPanel VerticalAlignment="Center">
                <Border DockPanel.Dock="Right" x:Name="track" Width="44" Height="26" CornerRadius="13" Background="#8494AA">
                  <Ellipse x:Name="knob" HorizontalAlignment="Left" Width="20" Height="20" Margin="3" Fill="White"/>
                </Border>
                <ContentPresenter VerticalAlignment="Center"/>
              </DockPanel>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsChecked" Value="True">
                <Setter TargetName="knob" Property="HorizontalAlignment" Value="Right"/>
                <Setter TargetName="track" Property="Background" Value="#2859E7"/>
                <Setter TargetName="shell" Property="Background" Value="#F4F8FF"/>
                <Setter TargetName="shell" Property="BorderBrush" Value="#94B4FF"/>
              </Trigger>
              <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="shell" Property="BorderBrush" Value="#2859E7"/></Trigger>
              <Trigger Property="IsEnabled" Value="False">
                <Setter Property="Cursor" Value="Arrow"/>
                <Setter TargetName="shell" Property="Background" Value="#F7F9FC"/>
                <Setter TargetName="track" Property="Background" Value="#C5CFDD"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style TargetType="TextBox">
      <Setter Property="IsReadOnly" Value="True"/>
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="TextWrapping" Value="Wrap"/>
      <Setter Property="VerticalScrollBarVisibility" Value="Auto"/>
      <Setter Property="FocusVisualStyle" Value="{StaticResource FocusRing}"/>
      <Setter Property="Template">
        <Setter.Value><ControlTemplate TargetType="TextBox"><ScrollViewer x:Name="PART_ContentHost"/></ControlTemplate></Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>
  <ScrollViewer HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto" Focusable="False">
    <Grid Width="828" MinHeight="540">
      <Grid.RowDefinitions>
        <RowDefinition Height="156"/><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/>
      </Grid.RowDefinitions>
      <Grid Background="#0B1936" ClipToBounds="True">
        <Image Name="Sky" Width="474" Height="249" Margin="0,-41,-28,-52" VerticalAlignment="Top" HorizontalAlignment="Right" Stretch="UniformToFill"
               RenderOptions.BitmapScalingMode="HighQuality" IsHitTestVisible="False">
          <Image.RenderTransform><TranslateTransform/></Image.RenderTransform>
        </Image>
        <Border>
          <Border.Background>
            <LinearGradientBrush StartPoint="0,0" EndPoint="1,0">
              <GradientStop Color="#071533" Offset="0"/>
              <GradientStop Color="#0E2552" Offset=".464"/>
              <GradientStop Color="#000E2552" Offset=".68"/>
            </LinearGradientBrush>
          </Border.Background>
        </Border>
        <Canvas IsHitTestVisible="False">
          <Canvas Name="Trail" ClipToBounds="True" Height="156">
            <Path StrokeThickness="1.4" StrokeDashArray="2.1 3.2" StrokeDashCap="Round"
                  Data="M360 78 C439 50 444 127 515 119 C563 114 531 72 508 93 C483 117 542 149 601 105 Q657 63 738 73">
              <Path.Stroke>
                <LinearGradientBrush StartPoint="0,0" EndPoint="1,0">
                  <GradientStop Color="#00FFFFFF" Offset="0"/>
                  <GradientStop Color="#E4FFFFFF" Offset=".48"/>
                  <GradientStop Color="White" Offset="1"/>
                </LinearGradientBrush>
              </Path.Stroke>
            </Path>
          </Canvas>
          <Canvas Name="Plane" Width="156" Height="138" Canvas.Left="-78" Canvas.Top="-69" RenderTransformOrigin=".5,.5">
            <Canvas.RenderTransform>
              <TransformGroup>
                <RotateTransform x:Name="Pitch"/>
                <TranslateTransform x:Name="Route"/>
              </TransformGroup>
            </Canvas.RenderTransform>
            <Canvas.Effect><DropShadowEffect BlurRadius="16" ShadowDepth="8" Color="#113E94" Opacity=".45"/></Canvas.Effect>
            <Canvas Canvas.Left="78" Canvas.Top="69">
              <Path Data="M-28 0L67 0L-37 18Z">
                <Path.Fill>
                  <LinearGradientBrush StartPoint="0,0" EndPoint=".8,.25">
                    <GradientStop Color="#2461D9" Offset="0"/><GradientStop Color="#92DEFF" Offset=".72"/>
                  </LinearGradientBrush>
                </Path.Fill>
              </Path>
              <Path Data="M-37 18L-21 5L67 0Z" Fill="#153D91"/>
              <Path Data="M-42 -30L67 0L-28 .3Z">
                <Path.RenderTransform><ScaleTransform x:Name="LeftWing"/></Path.RenderTransform>
                <Path.Fill>
                  <LinearGradientBrush StartPoint=".5,.1" EndPoint=".45,1">
                    <GradientStop Color="White" Offset=".23"/><GradientStop Color="#CAF6FF" Offset="1"/>
                  </LinearGradientBrush>
                </Path.Fill>
              </Path>
              <Path Data="M-21 5L67 0L-26 43Z">
                <Path.RenderTransform><ScaleTransform x:Name="RightWing"/></Path.RenderTransform>
                <Path.Fill>
                  <LinearGradientBrush StartPoint=".12,.14" EndPoint=".4,.89">
                    <GradientStop Color="White" Offset="0"/><GradientStop Color="#67F3D0" Offset=".76"/>
                    <GradientStop Color="#02BAD2" Offset="1"/>
                  </LinearGradientBrush>
                </Path.Fill>
              </Path>
            </Canvas>
          </Canvas>
          <Path Name="Cloud" Data="M550 138 Q609 130 664 108 C736 73 769 112 912 55L912 155H550Z">
            <Path.RenderTransform><TranslateTransform/></Path.RenderTransform>
            <Path.Effect><BlurEffect Radius="9"/></Path.Effect>
            <Path.Fill>
              <LinearGradientBrush StartPoint="0,.31" EndPoint="0,.81">
                <GradientStop Color="#F3FCFFFF" Offset="0"/>
                <GradientStop Color="#00E0FBFF" Offset="1"/>
              </LinearGradientBrush>
            </Path.Fill>
          </Path>
        </Canvas>
        <StackPanel Margin="42,0" VerticalAlignment="Center">
          <StackPanel Orientation="Horizontal">
            <Image Name="Brand" Width="182.4" Height="38" AutomationProperties.Name="МЭШ mcp" RenderOptions.BitmapScalingMode="HighQuality"/>
            <TextBlock Name="Version" Foreground="#BECCE4" FontSize="14" VerticalAlignment="Center" Margin="14,3,0,0"/>
          </StackPanel>
          <StackPanel Orientation="Horizontal" Margin="0,22,0,10">
            <TextBlock Name="Step" Foreground="#73F2D6" FontWeight="SemiBold"/>
            <TextBlock Text="·" Foreground="#A1B4D7" Margin="9,0"/>
            <TextBlock Name="Stage" Foreground="White" FontWeight="SemiBold"/>
          </StackPanel>
          <StackPanel Name="Steps" Orientation="Horizontal"/>
        </StackPanel>
      </Grid>
      <StackPanel Name="TitlePanel" Grid.Row="1" Margin="42,24,42,0">
        <StackPanel.RenderTransform><TranslateTransform/></StackPanel.RenderTransform>
        <TextBlock Name="Heading" FontWeight="SemiBold" FontSize="32" Foreground="#0B1936" TextWrapping="Wrap"/>
        <TextBlock Name="Subtitle" Style="{StaticResource Hint}" FontSize="16" Margin="0,6,0,0"/>
      </StackPanel>
      <Grid Name="PagePanel" Grid.Row="2" Margin="42,22,42,18">
        <Grid.RenderTransform><TranslateTransform/></Grid.RenderTransform>
        <StackPanel Name="Clients">
          <Grid>
            <Grid.ColumnDefinitions><ColumnDefinition/><ColumnDefinition Width="16"/><ColumnDefinition/></Grid.ColumnDefinitions>
            <CheckBox Name="Codex" AutomationProperties.Name="Подключить Codex">
              <StackPanel Orientation="Horizontal">
                <Viewbox Width="48" Height="48"><Canvas Width="48" Height="48">
                  <Path Data="M14 41 C6 41 1 36 1 28 Q1 21 7 17 C9 3 30 0 37 15 C51 18 49 40 36 41Z">
                    <Path.Fill>
                      <LinearGradientBrush StartPoint=".35,0" EndPoint=".7,1">
                        <GradientStop Offset="0" Color="#5CD9FF"/><GradientStop Offset=".5" Color="#1483FF"/><GradientStop Offset="1" Color="#2549DD"/>
                      </LinearGradientBrush>
                    </Path.Fill>
                  </Path>
                  <Path Data="M14 20L20 26L14 32 M24 32H33" Stroke="White" StrokeThickness="3.3" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
                </Canvas></Viewbox>
                <StackPanel Margin="15,0,0,0">
                  <TextBlock FontSize="18" Text="Codex" FontWeight="SemiBold" Foreground="#0B1936"/>
                  <TextBlock Name="CodexStatus" FontSize="14" Foreground="#53647C" Margin="0,3,0,0"/>
                </StackPanel>
              </StackPanel>
            </CheckBox>
            <CheckBox Grid.Column="2" Name="Claude" AutomationProperties.Name="Подключить Claude Code">
              <StackPanel Orientation="Horizontal">
                <Viewbox Width="48" Height="48"><Canvas Width="48" Height="48">
                  <Path Fill="#D96B43" Stroke="#D96B43" StrokeLineJoin="Round" StrokeThickness="1.4"
                        Data="M21 19 L14 5 L17 3 L24 18 L28 2 L31 3 L28 19 L40 8 L42 11 L30 22 L46 19 L46 23 L30 25 L44 31 L42 34 L29 28 L37 42 L33 44 L26 30 L25 46 L21 46 L22 30 L12 43 L9 41 L19 28 L4 35 L2 31 L18 25 L2 22 L3 18 L19 22 L7 12 L10 9Z"/>
                </Canvas></Viewbox>
                <StackPanel Margin="15,0,0,0">
                  <TextBlock FontSize="18" Text="Claude Code" FontWeight="SemiBold" Foreground="#0B1936"/>
                  <TextBlock Name="ClaudeStatus" FontSize="14" Foreground="#53647C" Margin="0,3,0,0"/>
                </StackPanel>
              </StackPanel>
            </CheckBox>
          </Grid>
          <DockPanel Margin="0,20,0,0">
            <Path Stroke="#637895" StrokeThickness="1.6" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Width="20" Height="20"
                  Data="M10 2A8 8 0 1 1 9.99 2 M10 9.5V14 M10 6V6.4" Margin="0,1,9,0" VerticalAlignment="Top"/>
            <TextBlock Name="ClientHint" Style="{StaticResource Hint}" FontSize="14"/>
          </DockPanel>
        </StackPanel>
        <StackPanel Name="Install" Margin="0,46,0,0">
          <DockPanel>
            <TextBlock Name="Percent" DockPanel.Dock="Right" Foreground="#2859E7" FontWeight="SemiBold" FontSize="18"/>
            <TextBlock Name="Action" FontWeight="SemiBold" FontSize="18"/>
          </DockPanel>
          <ProgressBar Name="Bar" Height="10" Margin="0,16,0,24" AutomationProperties.Name="Ход установки">
            <ProgressBar.Template>
              <ControlTemplate TargetType="ProgressBar">
                <Grid x:Name="PART_Track" Background="Transparent">
                  <Border Background="#EAF0FB" CornerRadius="5"/>
                  <Border x:Name="PART_Indicator" CornerRadius="5" HorizontalAlignment="Left">
                    <Border.Background>
                      <LinearGradientBrush StartPoint="0,0" EndPoint="1,0">
                        <GradientStop Offset="0" Color="#2859E7"/><GradientStop Offset="1" Color="#16BCB4"/>
                      </LinearGradientBrush>
                    </Border.Background>
                  </Border>
                </Grid>
              </ControlTemplate>
            </ProgressBar.Template>
          </ProgressBar>
          <TextBlock Style="{StaticResource Hint}" Text="Не закрывайте окно до завершения установки."/>
        </StackPanel>
        <StackPanel Name="Chrome">
          <TextBlock Name="Guide" Style="{StaticResource Hint}" Foreground="#203352"/>
          <Border Background="#F3F6FB" Padding="16,10,10,10" CornerRadius="12" Margin="0,14,0,13">
            <DockPanel>
              <Button Name="Copy" DockPanel.Dock="Right" Background="White" Foreground="#1F4BC6" Content="Скопировать путь"
                      Height="38" Padding="14,0" Margin="12,0,0,0" FontSize="14"/>
              <TextBox Name="Location" VerticalAlignment="Center" MaxHeight="51" FontSize="14" FontFamily="Consolas"
                       Foreground="#203352" AutomationProperties.Name="Папка расширения"/>
            </DockPanel>
          </Border>
          <DockPanel>
            <Ellipse Fill="#DC9019" Width="8" Height="8" Margin="2,0,9,0"/>
            <TextBlock Name="Status" TextWrapping="Wrap" FontSize="14" FontWeight="SemiBold" Foreground="#53647C"/>
          </DockPanel>
        </StackPanel>
        <StackPanel Name="Ready">
          <Border Background="#EEFBF7" CornerRadius="12" Padding="17,14">
            <DockPanel>
              <Border Name="Success" Background="#09785F" Width="28" Height="28" CornerRadius="14" Margin="0,0,14,0" RenderTransformOrigin=".5,.5">
                <Border.RenderTransform><ScaleTransform/></Border.RenderTransform>
                <Path Stroke="White" StrokeThickness="2.3" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round" Data="M8 14L12 18L20 10"/>
              </Border>
              <StackPanel>
                <TextBlock FontWeight="SemiBold" Foreground="#07604E" Text="Сервер и расширение подключены"/>
                <TextBlock Name="Summary" TextWrapping="Wrap" Foreground="#224E4C" Margin="0,4,0,0"/>
              </StackPanel>
            </DockPanel>
          </Border>
          <TextBlock Name="PromptHint" Style="{StaticResource Hint}" FontSize="14" Margin="0,17,0,2"/>
          <TextBlock Text="«Что задали на завтра в МЭШ?»" FontSize="19" FontWeight="SemiBold"/>
        </StackPanel>
        <Border Name="FailurePanel" Background="#FFF2EF" CornerRadius="12" Padding="18" VerticalAlignment="Top">
          <DockPanel>
            <Path Stroke="#B43621" StrokeThickness="1.9" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Width="22" Height="22"
                  VerticalAlignment="Top" Margin="0,0,12,0" Data="M11 2A9 9 0 1 1 10.99 2 M11 7V12 M11 15V15.4"/>
            <TextBox Name="Failure" Foreground="#942F20" MaxHeight="100" AutomationProperties.Name="Диагностика"/>
          </DockPanel>
        </Border>
      </Grid>
      <Border Name="Footer" Grid.Row="3" BorderThickness="0,1,0,0" BorderBrush="#E5EAF3" Padding="42,18,42,20">
        <DockPanel>
          <Button Name="Next" DockPanel.Dock="Right" Background="#2859E7" Foreground="White" Padding="24,0" MinWidth="150" IsDefault="True"/>
          <Button Name="Cancel" HorizontalAlignment="Left" Background="Transparent" Padding="14,0" Margin="-14,0,0,0" Foreground="#465878"/>
        </DockPanel>
      </Border>
    </Grid>
  </ScrollViewer>
</Window>
'@
    $reader = New-Object System.Xml.XmlNodeReader $markup
    try { return [Windows.Markup.XamlReader]::Load($reader) }
    finally { $reader.Dispose() }
}

# Commit the layout first. A short animation can be interrupted at any point, including
# by a completed installation, without holding up input or the worker's progress queue.
function Set-WizardTween($Target, $Property, [double]$To, [int]$Ms, [double]$From = $Target.GetValue($Property)) {
    $Target.BeginAnimation($Property, $null)
    $Target.SetValue($Property, $To)
    if (!$ui.Motion -or $From -eq $To -or ![Windows.SystemParameters]::ClientAreaAnimation -or [Windows.SystemParameters]::HighContrast) { return }
    $animation = [Windows.Media.Animation.DoubleAnimation]::new($From, $To, [Windows.Duration]::new([timespan]::FromMilliseconds($Ms)))
    $animation.EasingFunction = [Windows.Media.Animation.CubicEase]::new()
    $animation.FillBehavior = 'Stop'
    $Target.BeginAnimation($Property, $animation)
}

function Set-WizardFlight([string]$Page) {
    # Plane centre, pitch, visible length of the trail, parallax and duration.
    $x, $y, $angle, $trail, $offset, $duration = switch ($Page) {
        Clients { 604, 84, -30, 580,   0, 620 }
        Install { 659, 63, -37, 635,  -8, 820 }
        Chrome  { 705, 71, -22, 678, -17, 680 }
        Ready   { 747, 67, -30, 717, -26, 650 }
        Failure { 671, 81,  -7, 638,  -9, 460 }
    }
    Set-WizardTween $ui.Route ([Windows.Media.TranslateTransform]::XProperty) $x $duration
    Set-WizardTween $ui.Route ([Windows.Media.TranslateTransform]::YProperty) $y $duration
    Set-WizardTween $ui.Pitch ([Windows.Media.RotateTransform]::AngleProperty) $angle $duration
    Set-WizardTween $ui.Trail ([Windows.FrameworkElement]::WidthProperty) $trail $duration
    Set-WizardTween $ui.Sky.RenderTransform ([Windows.Media.TranslateTransform]::XProperty) $offset $duration
    Set-WizardTween $ui.Cloud.RenderTransform ([Windows.Media.TranslateTransform]::XProperty) (3 * $offset) $duration
    $mist = if ($Page -eq 'Chrome') { .72 } else { 0 }
    Set-WizardTween $ui.Cloud ([Windows.UIElement]::OpacityProperty) $mist 460
    if ($Page -eq 'Clients') {
        Set-WizardTween $ui.LeftWing ([Windows.Media.ScaleTransform]::ScaleYProperty) 1 800 .08
        Set-WizardTween $ui.RightWing ([Windows.Media.ScaleTransform]::ScaleYProperty) 1 1080 .05
    } elseif ($Page -eq 'Ready') {
        Set-WizardTween $ui.Success.RenderTransform ([Windows.Media.ScaleTransform]::ScaleXProperty) 1 520 .35
        Set-WizardTween $ui.Success.RenderTransform ([Windows.Media.ScaleTransform]::ScaleYProperty) 1 520 .35
    }
}

function Set-WizardProgress([double]$Percent) {
    # Value is also the completion check. Animate just the visual fill, never the value.
    $previous = $ui.Bar.Value
    $ui.Bar.Value = $Percent
    $ui.Percent.Text = "$Percent %"
    if (!$ui.Motion -or $Percent -le 0) { return }
    $null = $ui.Bar.ApplyTemplate()
    $fill = $ui.Bar.Template.FindName('PART_Indicator', $ui.Bar)
    if ($fill) {
        $ratio = $previous * $fill.RenderTransform.Value.M11 / $Percent
        $fill.RenderTransform = [Windows.Media.ScaleTransform]::new()
        Set-WizardTween $fill.RenderTransform ([Windows.Media.ScaleTransform]::ScaleXProperty) 1 260 $ratio
    }
}

function Set-WizardPage([string]$Page) {
    $ui.Page = $Page
    $ui.Cancel.Content = 'Отмена'
    $ui.Next.Tag = [Windows.Media.Geometry]::Parse('M2,9H16 M10,3L16,9L10,15')
    switch ($Page) {
        Clients {
            $step = 1
            if ($ui.Codex.IsEnabled -or $ui.Claude.IsEnabled) {
                $ui.Heading.Text = 'Куда подключить МЭШ?'
                $ui.Subtitle.Text = 'Выберите приложения, чтобы узнавать расписание и домашние задания в чате.'
            } else {
                $ui.Heading.Text = 'Приложения не найдены'
                $ui.Subtitle.Text = 'Сервер и расширение Chrome можно установить отдельно.'
            }
            $ui.Next.Content = if ($ui.Upgrade) { 'Обновить' } else { 'Установить' }
        }
        Install {
            $step = 2
            $ui.Heading.Text = 'Устанавливаем МЭШ mcp'
            $ui.Subtitle.Text = 'Готовим локальный сервер, расширение Chrome и настройки приложений.'
            Set-WizardProgress 0
            $ui.Action.Text = 'Начинаем установку'
        }
        Chrome {
            $step = 3
            $ui.Heading.Text = 'Подключите расширение'
            $ui.Subtitle.Text = 'Откройте chrome://extensions в том профиле Chrome, где вы вошли в МЭШ.'
            $ui.Guide.Text = "Включите «Режим разработчика» в правом верхнем углу.`nНажмите «Загрузить распакованное расширение» и вставьте путь к папке."
            if ($ui.Upgrade) { $ui.Guide.Text = "Нажмите ↻ на карточке «МЭШ mcp».`nЕсли её нет, включите «Режим разработчика» и загрузите расширение из этой папки." }
            $ui.Status.Text = 'Ожидаем подключения расширения…'
            $ui.Next.Content = 'Открыть Chrome'
            $ui.Next.Tag = [Windows.Media.Geometry]::Parse('M3,15L15,3 M4,3H15V14')
            $ui.Cancel.Content = 'Закончить позже'
            $ui.CheckAt = [datetime]::MinValue
        }
        Ready {
            $step = 4
            $ui.Heading.Text = 'МЭШ подключена'
            $connected = @($ui.Results.Values) -match 'подключён'
            $ui.Subtitle.Text = if ($connected) {
                'Перезапустите выбранные приложения и проверьте, что в Chrome вы вошли в МЭШ.'
            } elseif (!$ui.Results.Count) {
                'Чтобы добавить Codex или Claude Code, снова запустите Install.cmd и выберите приложение.'
            } else {
                'Проверьте настройки MCP в приложении и снова запустите Install.cmd.'
            }
            $ui.PromptHint.Text = if ($connected) { 'Попробуйте спросить в новом чате' } else { 'Пример запроса после подключения приложения' }
            $summary = foreach ($client in 'Codex','Claude') {
                $label = if ($client -eq 'Claude') { 'Claude Code' } else { $client }
                $value = if ($ui.Results[$client]) { $ui.Results[$client] } else { 'пропущено' }
                "$label — $value"
            }
            $ui.Summary.Text = $summary -join '       ·       '
            $ui.Next.Tag = [Windows.Media.Geometry]::Parse('M2,9L7,14L16,4')
            $ui.Next.Content = 'Готово'
            $ui.Cancel.Content = 'Скопировать запрос'
        }
        Failure {
            $step = 2
            $ui.Heading.Text = 'Установка прервана'
            $ui.Subtitle.Text = 'После устранения ошибки можно вернуться к выбору приложений и повторить установку.'
            $ui.Next.Content = 'К выбору приложений'
            $ui.Next.Tag = $null
            $ui.Cancel.Content = 'Закрыть'
        }
    }
    foreach ($name in 'Clients','Install','Chrome','Ready','Failure') {
        $target = if ($name -eq 'Failure') { $ui.FailurePanel } else { $ui[$name] }
        $target.Visibility = if ($Page -eq $name) { 'Visible' } else { 'Collapsed' }
    }
    $ui.Footer.Visibility = if ($Page -eq 'Install') { 'Collapsed' } else { 'Visible' }
    $ui.Step.Text = "Шаг $step из 4"
    $ui.Stage.Text = if ($Page -eq 'Failure') { 'Диагностика' } else {
        @('Приложения','Установка','Google Chrome','Проверка')[$step - 1]
    }
    for ($i=1; $i -le 4; $i++) {
        $ui.Steps.Children[$i - 1].Background = if ($i -le $step) { '#70EFD1' } else { '#495F84' }
    }
    $ui.Next.IsDefault = $Page -ne 'Chrome'
    Set-WizardFlight $Page
    foreach ($panel in $ui.TitlePanel,$ui.PagePanel) {
        Set-WizardTween $panel ([Windows.UIElement]::OpacityProperty) 1 260 .32
        Set-WizardTween $panel.RenderTransform ([Windows.Media.TranslateTransform]::YProperty) 0 340 9
    }
}

function Initialize-MeshWizard([string]$Version, [hashtable]$Clients, [string]$Extension, [bool]$Upgrade,
        [string]$Brand = (Join-Path $PSScriptRoot 'payload\app\extension\icons\brand.png')) {
    $ui.Window = New-MeshWindow
    $ui.Upgrade = $Upgrade
    $ui.Expected = $Version
    $ui.Results = @{}
    $ui.Motion = $false
    foreach ($name in ('Sky Brand Steps Version Step Stage Footer FailurePanel Heading Subtitle Clients Codex Claude CodexStatus ClaudeStatus ClientHint Install Action Bar Percent Chrome Guide Location Copy Status Ready Summary PromptHint Failure Next Cancel Route LeftWing RightWing Pitch Trail Cloud TitlePanel PagePanel Success' -split ' ')) {
        $ui[$name] = $ui.Window.FindName($name)
    }
    $ui.Window.MaxWidth = [Windows.SystemParameters]::WorkArea.Width
    $ui.Window.MaxHeight = [Windows.SystemParameters]::WorkArea.Height
    $ui.Version.Text = "v$Version"
    $ui.Location.Text = $Extension
    # Decode eagerly so the extracted ZIP can be removed even while WPF caches the image.
    foreach ($asset in @{Sky = (Join-Path $PSScriptRoot 'horizon.png'); Brand = $Brand}.GetEnumerator()) {
        $stream = [IO.File]::OpenRead($asset.Value)
        try {
            $image = New-Object Windows.Media.Imaging.BitmapImage
            $image.BeginInit()
            $image.CacheOption = 'OnLoad'
            $image.StreamSource = $stream
            $image.EndInit()
            $image.Freeze()
            $ui[$asset.Key].Source = $image
        } finally { $stream.Dispose() }
    }
    for ($i = 1; $i -le 4; $i++) {
        $segment = New-Object Windows.Controls.Border -Property @{ Width = 68; Height = 4; CornerRadius = '2'; Margin = '0,0,6,0' }
        $null = $ui.Steps.Children.Add($segment)
    }
    $hover = {
        param($button)
        $tint = $button.Template.FindName('tint', $button)
        Set-WizardTween $tint ([Windows.UIElement]::OpacityProperty) ([int]$button.IsMouseOver) 145
    }
    foreach ($button in $ui.Next,$ui.Cancel,$ui.Copy) {
        $button.Add_MouseEnter($hover)
        $button.Add_MouseLeave($hover)
    }
    $slide = {
        param($box)
        if (!$ui.Motion) { return }
        $knob = $box.Template.FindName('knob', $box)
        $shift = if ($box.IsChecked) { -18 } else { 18 }
        $from = $knob.RenderTransform.Value.OffsetX + $shift
        $knob.RenderTransform = [Windows.Media.TranslateTransform]::new()
        Set-WizardTween $knob.RenderTransform ([Windows.Media.TranslateTransform]::XProperty) 0 195 $from
    }
    foreach ($client in 'Codex','Claude') {
        $ui[$client].IsEnabled = $ui[$client].IsChecked = [bool]$Clients[$client]
        $ui[$client].Add_Checked($slide)
        $ui[$client].Add_Unchecked($slide)
        $ui["$($client)Status"].Text = if ($Clients[$client]) { 'Приложение найдено' } else { 'Приложение не найдено' }
    }
    $ui.ClientHint.Text = if ($Clients.Codex -or $Clients.Claude) {
        'Сервер будет запускаться при входе в вашу учётную запись Windows.'
    } else {
        "Сервер запустится при входе в Windows.`nКогда установите Codex или Claude Code, снова запустите Install.cmd."
    }
    Set-WizardPage Clients
    $ui.Window.Add_Loaded({
        $ui.Motion = $true
        Set-WizardFlight $ui.Page
    })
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
            Set-WizardProgress $item.Percent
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
        elseif ($status.extensionVersion -ne $ui.Expected) { $ui.Status.Text = 'Нажмите ↻ на карточке «МЭШ mcp» в Chrome.' }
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
                catch { $null = [Windows.MessageBox]::Show($ui.Window,'Откройте chrome://extensions в Google Chrome вручную.','МЭШ mcp') }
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
        $null = [Windows.MessageBox]::Show($_.Exception.GetBaseException().Message, 'Установка МЭШ mcp', 'OK', 'Error')
        exit 1
    }
}
