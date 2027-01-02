# Unity CLI — рабочий вход в Editor

Решение (2026-12-30): автоматизация проекта идёт через **официальный CLI** MCP-for-Unity,
а не через MCP-инструменты харнесса. Сам сервер и пакет те же: CLI — ещё один клиент
к `http://127.0.0.1:8080`.

## Как устроено

- Пакет в проекте: `Packages/manifest.json` → `com.coplaydev.unity-mcp` `v10.3.0`.
- Клиент запускается через `uvx`, пин совпадает с пакетом:
  `uvx --from mcpforunityserver==10.3.0 unity-mcp ...`
- `Tools/unity-cli.ps1` — обёртка (аргументы пробрасываются как есть, код возврата
  `unity-mcp` не меняется). Запуск из корня проекта в PowerShell.
- Пин `==10.3.0` фиксирован: `uvx --from name==ver` ставит ровно эту версию и не обновляет её.
- `unity-mcp.exe` в `PATH` (Python 3.12 Scripts) — глобальная установка `10.1.0`;
  она старше пакета и для проекта не используется. Нужен `uvx` (есть в PATH).
- `.pi/mcp.json` (`UnityMCP → http://127.0.0.1:8080/mcp`) оставлен как есть и не
  поддерживается; MCP-инструменты в сессии могут отсутствовать — это нормально.
- Порт 8080 — только localhost; в CLI встроено предупреждение при не-localhost.

## Команды (по `--help` установленного 10.3.0)

| Задача                   | Команда                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Жив ли сервер / редактор | `./Tools/unity-cli.ps1 status`                                                                                   |
| Список/выбор инстанса    | `instance list`, `instance set <hash>`, `instances`                                                              |
| Консоль                  | `editor console --type error --count 20`                                                                         |
| Обновить ассеты/скрипты  | `editor refresh --compile`                                                                                       |
| Play Mode                | `editor play`, `editor stop`, `editor pause`                                                                     |
| Тесты асинхронно         | `editor tests --mode EditMode --async` → `editor poll-test <job> --wait 60 --failed-only`                        |
| Тесты с ожиданием        | `editor tests --mode PlayMode --wait 60 --failed-only`                                                           |
| C# через Editor          | `code execute "return Application.unityVersion;"`, `code execute -f Tools/GamePipeline/reset-editor-settings.cs` |
| Пункт меню               | `editor menu "File/Save"`                                                                                        |
| Сборка                   | `build run --target webgl -o Builds/WebGL`, `build status`, `build cancel`                                       |
| Настройки сборки         | `build scenes`, `build settings`, `build platform`, `build profiles`                                             |
| Сцены/префабы/объекты    | `scene ..., prefab ..., gameobject ...`                                                                          |
| Сырой вызов              | `raw manage_scene '{"action": "get_hierarchy"}'`                                                                 |
| Свои C#-инструменты      | `editor custom-tool ...`, `tool ...`                                                                             |

Справка по любой ветке: `./Tools/unity-cli.ps1 <command> --help`.

## Правила

1. Глобальные опции (`--host -p 8080 --timeout 60 --format json --instance <hash> -v`)
   идут **до** подкоманды: `./Tools/unity-cli.ps1 --format json status`.
   После подкоманды они не принимаются (утверждение проверено: `status --format json`
   → exit 2 «Usage»).
2. Результат проверки — код возврата процесса и его вывод. В PowerShell не передавать вывод
   CLI в `Select-Object/Format-Table` внутри проверки: пайп меняет `$LASTEXITCODE`.
3. Длинные прогоны (тесты, сборка) запускать с `--async` и опрашивать `editor poll-test
<job>` / `build status <job>`, пока статус не станет финальным; либо `editor tests
--wait 60` (ждать до N секунд).
4. Изменения `*.unity`/`*.prefab` — через CLI (это тот же сервер, что и у MCP), вне
   Play Mode. Перед правками: `editor stop` → правка/refresh → дождаться компиляции →
   `editor console --type error` пуст → тесты.
5. Не запускать `Unity.exe -batchmode -runTests` при открытом проекте.

## Ограничения и отличия от MCP

- Аргументы — те же, что у MCP-инструментов (`manage_gameobject`, `manage_scene`, …);
  схему конкретной команды смотреть в `./Tools/unity-cli.ps1 <command> --help`.
- Скриншоты возвращаются путём/в JSON, а не картинкой в чат: смотреть файл через
  `read` после `manage_camera(action="screenshot")` / `editor custom-tool`.
- Пайплайн-скрипты в `Tools/GamePipeline/` — отдельный слой гейтов (режим A, см. `references/agent-workbook.md` §3); вход в Editor только через CLI. При режиме B (plain Unity + git) гейты не применяются, CLI остаётся.
- `uvx` при первом запуске новой версии тянет пакет из сети; без сети работает
  только уже прогретый кэш (`%LOCALAPPDATA%\uv\cache`).

## Проверка на этой машине (2026-12-30)

- `./Tools/unity-cli.ps1 --version` → `unity-mcp, version 1.0.0`, exit 0.
- `./Tools/unity-cli.ps1 --help` → exit 0; `./Tools/unity-cli.ps1 editor tests --help` → exit 0.
- `./Tools/unity-cli.ps1 status` → exit 1, `Cannot connect to Unity MCP server at
127.0.0.1:8080` — Unity Editor не запущен, порт 8080 никто не слушает.
  Это ожидаемое состояние: живой прогон возможен после открытия Editor.
- `./Tools/unity-cli.ps1 --port 8099 status` → exit 1, `Cannot connect ... at
127.0.0.1:8099` — глобальные опции обёрткой пробрасываются.
- `./Tools/unity-cli.ps1 status --format json` → exit 2 `Usage: unity-mcp status
[OPTIONS]` — глобальные опции после подкоманды не работают (см. правило 1).
- `unity-mcp.exe` из PATH → `mcpforunityserver 10.1.0`; для проекта не использовать.
- Против живого Editor команды из таблицы выше ещё не запускались.
