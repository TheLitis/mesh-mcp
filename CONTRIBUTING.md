# Разработка МЭШ MCP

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

В Chrome загрузите папку `extension` через `chrome://extensions` и один раз нажмите значок «МЭШ MCP». Для перезагрузки подключённого расширения используйте `npm run reload:extension`.

<details>
<summary>Альтернативные режимы подключения</summary>

- `--devtools` использует удалённую отладку существующего Chrome. При таком подключении плеер ЦДЗ может показать предупреждение. [Документация Chrome](https://developer.chrome.com/docs/devtools/agents/get-started/configuration/#automatic-connection-chrome-144)
- `--chrome-extension` работает с расширением Playwright. Для другого профиля задайте `MESH_CHROME_PROFILE`, например `Profile 2`. [Расширение Playwright](https://chromewebstore.google.com/detail/playwright-extension/mmlmfjhmonkocbjadbfplnigmagldckm)
- `--separate-profile` использует отдельный профиль. Запустите `node src/browser.mjs --sign-in`, войдите в МЭШ и закройте окно. Профиль хранится в `%LOCALAPPDATA%\MeshMcp\Chrome` и используется одним MCP-сеансом за раз.

</details>

## Сборка ZIP

На Windows выполните `powershell.exe -NoProfile -File scripts/windows/Build.ps1`. Архив и файл SHA-256 появятся в `output\release`.

## Перед запросом на слияние

Опишите изменившийся сценарий, версию Chrome и выполненные проверки. Для ошибок плеера приложите короткий обезличенный пример HTML или воспроизведение на локальной странице. Пользуйтесь [формой ошибки](https://github.com/TheLitis/mesh-mcp/issues/new?template=bug.yml) и правилами [публикации диагностических данных](SECURITY.md).
