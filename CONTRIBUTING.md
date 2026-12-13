# Разработка МЭШ mcp

Для разработки нужны Node.js 22 или новее и npm. Тесты расширения используют отдельный Chromium и работают с локальными примерами страниц.

```powershell
npm ci
npx playwright install chromium
npm run check
npm test
```

| Папка | Содержимое |
| --- | --- |
| [`src/`](src/) | MCP-инструменты, локальный процесс и подключение к браузеру. |
| [`extension/`](extension/) | Расширение Chrome, чтение Дневника и управление плеером. |
| [`scripts/windows/`](scripts/windows/) | Сборка ZIP и установка на Windows. |
| [`test/`](test/) | Проверки инструментов, форматов заданий и подключения к Chromium. |

## Установка из исходников

Выполните из корня репозитория в PowerShell.

```powershell
npm ci
node src/extension-mesh.mjs
powershell.exe -NoProfile -File scripts/install-background-bridge.ps1
$meshNode = (Get-Command node.exe).Source
$meshServer = (Resolve-Path 'src/server.mjs').Path
codex mcp add mesh -- $meshNode $meshServer
claude mcp add --scope user --transport stdio mesh -- $meshNode $meshServer
```

В Chrome загрузите папку `extension` через `chrome://extensions` и один раз нажмите значок «МЭШ mcp». Для перезагрузки подключённого расширения используйте `npm run reload:extension`.

<details>
<summary>Альтернативные режимы подключения</summary>

- `--devtools` использует удалённую отладку существующего Chrome. При таком подключении плеер ЦДЗ может показать предупреждение. [Документация Chrome](https://developer.chrome.com/docs/devtools/agents/get-started/configuration/#automatic-connection-chrome-144)
- `--chrome-extension` работает с расширением Playwright. Для другого профиля задайте `MESH_CHROME_PROFILE`, например `Profile 2`. [Расширение Playwright](https://chromewebstore.google.com/detail/playwright-extension/mmlmfjhmonkocbjadbfplnigmagldckm)
- `--separate-profile` использует отдельный профиль. Запустите `node src/browser.mjs --sign-in`, войдите в МЭШ и закройте окно. Профиль хранится в `%LOCALAPPDATA%\MeshMcp\Chrome` и используется одним MCP-сеансом за раз.

</details>

## Сборка ZIP

На Windows выполните `powershell.exe -NoProfile -File scripts/windows/Build.ps1`. Архив и файл SHA-256 появятся в `output\release`.

## Визуальная проверка

Запустите из корня проекта в Windows PowerShell

```powershell
powershell.exe -STA -NoProfile `
  -ExecutionPolicy Bypass `
  -File test/render-windows.ps1
```

В `output/gui-review` появятся пять экранов мастера с тестовыми данными. Сравните их с [инструкцией](docs/installation.md). Для панели Chrome проверьте подключение, активный запрос, паузу и отсутствие связи. Тесты расширения используют отдельный профиль.

Логотипы, баннеры и схему передачи данных собирает `node scripts/graphics.mjs` в Windows с установленными Segoe UI и Chromium для Playwright. [Сборка видеороликов и анимаций](scripts/motion/README.md) выполняется отдельно от установки MCP.

Для иллюстраций используйте [знак проекта](docs/media/logo.svg), тёмно-синий `#0B152D` и мятный `#70EFD1`. При замене анимаций обновите одноимённые статические PNG в `assets/motion`. Проверьте README при ширине экрана 390 пикселей и с включённым сокращением движения. Не публикуйте данные профиля, ссылки на попытки и ключи подключения.

## Перед запросом на слияние

Опишите изменившийся сценарий, версию Chrome и выполненные проверки. Для ошибок плеера приложите короткий обезличенный пример HTML или воспроизведение на локальной странице. Пользуйтесь [формой ошибки](https://github.com/TheLitis/mesh-mcp/issues/new?template=bug.yml) и правилами [публикации диагностических данных](SECURITY.md).
