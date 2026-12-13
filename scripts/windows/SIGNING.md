# Подпись Authenticode для Windows

Обычная сборка `Build.ps1` выпускает ZIP без подписи скриптов. Для подписанной сборки нужны Windows PowerShell 5.1, x64 SignTool из Windows SDK, действующий сертификат издателя с назначением Code Signing и доступом к закрытому ключу, а также адрес службы отметок времени RFC 3161. Сборка использует хранилище Windows. Ключ остаётся у издателя.

## Подготовка

В корне проекта выведите подходящие сертификаты и выберите отпечаток нужного издателя.

```powershell
Get-ChildItem Cert:\CurrentUser\My,Cert:\LocalMachine\My -CodeSigningCert |
    Where-Object { $_.HasPrivateKey } |
    Select-Object Subject, Thumbprint, NotBefore, NotAfter, PSParentPath
```

Для хранилища текущего пользователя оставьте `CurrentUser`. Для сертификата компьютера укажите `LocalMachine`. Отпечаток состоит из 40 шестнадцатеричных символов без пробелов. Используйте адрес службы отметок времени, который рекомендует ваш удостоверяющий центр. Не передавайте пароли и токены в URL.

## Сборка

Запускайте из корня проекта в новой выходной папке, чтобы не перепутать файлы с предыдущим выпуском.

```powershell
$thumbprint = Read-Host 'Отпечаток сертификата'
$timestamp = Read-Host 'Адрес службы RFC 3161'
$out = Join-Path $PWD ('output\signed-' + [guid]::NewGuid().ToString('N'))
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\windows\Build.ps1 `
    -OutputDirectory $out -SigningStore CurrentUser `
    -SigningThumbprint $thumbprint -TimestampServer $timestamp
if ($LASTEXITCODE -ne 0) { throw 'Сборка не прошла проверку' }
```

Сборка подписывает копии `Wizard.ps1`, `Install.ps1`, `Setup.ps1`, `payload/app/scripts/install-background-bridge.ps1` и `payload/app/scripts/start-bridge.vbs`. SignTool выбирает сертификат по отпечатку и использует SHA-256 для подписи файла и отметки времени. Для каждого скрипта выполняется `signtool verify /pa /tw`. Дополнительно PowerShell проверяет статус `Valid`, отпечаток издателя и наличие сертификата службы времени.

Если передан хотя бы один параметр подписи, обязательны и отпечаток, и адрес службы времени. Отказ подписи, отсутствие отметки времени, предупреждение SignTool или ошибка проверки останавливают сборку до замены ZIP. Учитывайте, что в ранее использованной выходной папке может остаться старый архив.

## Проверка после распаковки

В папке с распакованным ZIP проверьте все четыре файла. Получите ожидаемый отпечаток издателя по независимому доверенному каналу.

```powershell
$expected = Read-Host 'Ожидаемый отпечаток'
foreach ($file in @('Wizard.ps1', 'Install.ps1', 'Setup.ps1',
    'payload\app\scripts\install-background-bridge.ps1', 'payload\app\scripts\start-bridge.vbs')) {
    $sig = Get-AuthenticodeSignature -LiteralPath $file
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $expected -or
        !$sig.TimeStamperCertificate) { throw "Ошибка подписи $file" }
}
```

Подпись скриптов не распространяется на ZIP, файлы запуска `.cmd`, расширение и JavaScript. Для всего архива отдельно проверяйте SHA-256 и подпись OpenPGP, если издатель её приложил. Сведения о параметрах проверки доступны в [документации Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool).
