# PIGUI Unity Agent Workbook

Рабочая карта для агента: с чего начать, куда идти за правилом, как отчитываться. Обязательные правила стека — в `agent-stack.md`; этот файл их не заменяет, а маршрутизирует и задаёт форматы.

---

## 1. Маршрутизатор «задача → документ»

| Задача / вопрос                                        | Куда идти                                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Что вообще в стеке и какие версии                      | `agent-stack.md` §1 «Стек (фиксировано)» + «Точные UPM-пины»                             |
| Новый проект с нуля                                    | `SKILL.md` «Start a new game project» → `bootstrap-unity-project.mjs` → чек-лист §6 ниже |
| Ввод (клавиатура/мышь/геймпад), legacy vs Input System | `agent-stack.md` §1 «Ввод» + `docs/unity-stack-input-and-di.md` в проекте                |
| DI-scopes, VContainer, где хранить состояние           | `agent-stack.md` §5 «Архитектура» + §2 ниже                                              |
| UI, локализация, TMP-атласы                            | `agent-stack.md` §5 «UI и локализация»                                                   |
| Сейвы, MemoryPack, GamePush ServerTime                 | `agent-stack.md` §5 «Сейвы», «GamePush»                                                  |
| Рендер, URP, текстуры, память                          | `agent-stack.md` §4, §5 «Ресурсы, рендер, память», skill `game-visuals`                  |
| Аудио, миксер, SFX                                     | `agent-stack.md` §5, skill `audio-design`                                                |
| Ассеты, лицензии, provenance                           | `asset-policy.md` + `sources-catalog.md`                                                 |
| Стиль, палитра, UI-контракт                            | `style-continuity.md`                                                                    |
| Тесты и доказательства (EditMode/PlayMode, build)      | `agent-stack.md` §3.3 + §4 этого файла + `docs/unity-cli.md` в проекте                   |
| Сборка WebGL, размер билда                             | `agent-stack.md` §4 + skill `unity-build-size`                                           |
| Что запрещено                                          | `agent-stack.md` §8                                                                      |
| `GameDesign/*`, intake, гейты                          | `contracts.md` (режим A, §3 ниже)                                                        |
| Старые проекты и legacy-исключения                     | `agent-stack.md` «Связь с автоматизацией»                                                |

---

## 2. DI и ввод — коротко

- Composition root один: `ApplicationEntryPoint` (`RuntimeInitializeOnLoadMethod(BeforeSceneLoad)`, always-alive root).
- Дальше только два scope: `ProjectLifetimeScope` (сервисы на сессию) → `SceneLifetimeScope` (сцена). Третий scope — по реальной нужде.
- Mutable-состояние — только в scope; статики для состояния, `ServiceLocator`, `FindObjectOfType` в геймплее запрещены.
- Готовый каркас и адаптер ввода — в `Assets/Game/GameKit/Runtime/` (starter).
- Раскладка по умолчанию: `IGameInput` (`Move`, `Look`, `PointerPosition`, `IsHeld`, `WasPressed`, `WasReleased`, `GameInputAction`). Клавиши/оси — только в `LegacyGameInput`; тесты подменяют `ILegacyInputSource`.
- Геймпад legacy-v1: `Horizontal`/`Vertical` (левая палка) и `Pad Look X`/`Pad Look Y`, `Pad Fire`/`Pad Aim`/`Pad Reload`/`Pad Interact`/`Pad Jump`/`Pad Sprint` в `ProjectSettings/InputManager.asset`.
- Пак на Input System — только с адаптером поверх `IGameInput` и записью в provenance (§5.1 `Packages` ниже).

---

## 3. Режимы работы

### Режим A — пайплайн с гейтами (по умолчанию для новых проектов)

- `AGENTS.md` нового проекта (пишет bootstrap) ведёт по operating card: `node Tools/GamePipeline/gameflow.mjs status` → `next` → выполнить только следующую фазу.
- Фазы: `intake` → `style` → `assets` → `gameplay` → `evidence` → `final`. Контракты — в `GameDesign/contracts.json`, `style-bible.json`, `asset-manifest.json`; требования — в `contracts.md`.
- Нельзя писать код/контракты до ответов пользователя на intake и его подтверждения в `decisions.md`.
- Готовность = свежий зелёный `node Tools/GamePipeline/gameflow.mjs final` + реальные превью и билд, без фейковых изображений.

### Режим B — plain Unity + git (существующие проекты, например Zombie Incremental)

- Пайплайн и `GameDesign/`-гейты не применяются (пользователь их отменил для проекта). Нет гейтов — нет требования заполнять `contracts.json`/`style-bible.json`; документирование идёт в `docs/` и `AGENTS.md` проекта.
- Обязательным остаётся ядро стека: §1/§4/§5 `agent-stack.md` (версии и запреты, WebGL-настройки, runtime-правила, ввод, DI), реальные EditMode/PlayMode-тесты и release-билд через CLI, честные отчёты, обновление `AGENTS.md`/`docs` при изменении поведения.
- Локальные правила проекта (`AGENTS.md`, `.ai-memory/STACK.md`, если есть) важнее общей книги; существующий ввод проекта (Input System/Both) не мигрируется без явного решения пользователя.
- Отступления от общего стека всё равно фиксируются в проектной документации (в `docs/decisions.md` или эквиваленте проекта) с причиной и подтверждением.

### Что выбрать

- Новый проект, создан через `bootstrap-unity-project.mjs` → A (по умолчанию).
- Проект без `Tools/GamePipeline` или где пользователь отменил гейты → B.

---

## 4. Окружение и CLI

- Unity Editor: `G:\UnityHub\6000.3.24f1\Editor\Unity.exe` (пин проекта — `6000.3.24f1`; на машине также 6000.4.7f1 и 2022.3.55f1 — не использовать для стека). Живой Editor держать открытым; не запускать `Unity.exe -batchmode -runTests` на открытом проекте.
- Поднять закрытый Editor (нет `Temp/UnityLockfile`):
  `Start-Process -FilePath 'G:\UnityHub\6000.3.24f1\Editor\Unity.exe' -ArgumentList '-projectPath', '<путь проекта>'`
  Дождаться `./Tools/unity-cli.ps1 status` → OK.
- CLI-вход: `./Tools/unity-cli.ps1 ...` из корня проекта (обёртка `uvx --from mcpforunityserver==10.3.0 unity-mcp`, пин совпадает с `com.coplaydev.unity-mcp v10.3.0`). Нужен `uvx` в PATH; глобальный `unity-mcp.exe` 10.1.0 из PATH не использовать.
- Глобальные опции (`--host --port 8080 --timeout 60 --format json --instance <hash> -v`) — **до** подкоманды.
- Основные команды (полная таблица — `docs/unity-cli.md` проекта): `status`; `editor console --type error --count 20`; `editor refresh --compile`; `editor tests --mode EditMode --async` → `editor poll-test <job> --wait 60 --failed-only`; `editor tests --mode PlayMode --wait 60 --failed-only`; `code execute "return Application.unityVersion;"`; `editor menu "Tools/Stack/Apply Stack Settings"`; `build run --target webgl -o Builds/WebGL` → `build status`; `scene ...` / `prefab ...` / `gameobject ...`.
- Правила: перед правками сцены `editor stop` → правка/refresh → дождаться компиляции → пустой `editor console --type error` → тесты. Результат проверки — код возврата процесса и вывод; не оборачивать вывод CLI в `Select-Object/Format-Table` внутри проверки (`$LASTEXITCODE`/пайп).
- `mcpforunity://`-ресурсы из CLI не читаются; состояние смотреть `scene hierarchy`, `editor console`, `code execute`.
- `.pi/mcp.json` — опционально, ничего от него не зависит.

---

## 5. Шаблоны артефактов

### 5.1. `GameDesign/decisions.md` (режим A; в режиме B — эквивалент проекта)

Гейты распознают записи по словам (см. `check-game-contracts.mjs`):

- подтверждение intake: в тексте есть `intake`/`userConfirmed`/`user confirmed`/`входн`/`пользовател` **и** `confirm`/`approv`/`подтвержд`/`соглас`;
- отклонение по бюджету: в тексте есть точная строка `deviationReason` из `perf-report.json` **или** слова `deviation`/`отклонен`/`исключен` **и** `approv`/`confirm`/`подтвержд`/`соглас`.

```markdown
# <Project> decisions

## Intake approval

- 2026-01-01, intake подтверждён пользователем: "«точная цитата пользователя»" (userConfirmed: true).
- Ответы: GameDesign/intake-answers.json; контракты: GameDesign/contracts.json.

## Deviations

- deviationReason: "avgFrameMs 18.2 > budget 16.6 on WebGL release: heavy zombie count; approved by user 2026-01-02 (confirm)".
  (строка с причиной дословно совпадает с полем deviationReason в perf-report.json; рядом — слово подтверждения)

## Packages / input provenance

- pack: Low Poly Shooter Pack v1.0.0, license: <license>, source: <url>, uses Input System: yes, adapter: Assets/Game/Scripts/Runtime/Player/LegacyPlayerInputDriver.cs (Proof: адаптер поверх IGameInput, пакет не протекает в gameplay).

## Decisions

- 2026-01-01, <решение>: выбрано <X> вместо <Y>, потому что <причина>; evidence: <команда/файл>.
- Отклонение от стека: <что>, причина: <почему>, подтверждение пользователя: <дата/цитата>, статус: подтверждено.
```

### 5.2. `GameDesign/unity-evidence.json` (проверяет `check-unity-evidence.mjs`)

```json
{
  "version": 1,
  "generatedAt": "2026-01-01T12:00:00.000Z",
  "editMode": {
    "command": "./Tools/unity-cli.ps1 editor tests --mode EditMode --wait 60",
    "passed": 12,
    "failed": 0
  },
  "playMode": {
    "command": "./Tools/unity-cli.ps1 editor tests --mode PlayMode --wait 120",
    "passed": 8,
    "failed": 0
  },
  "build": { "target": "WebGL", "outputPath": "Builds/WebGL", "stripping": "High" },
  "metrics": {
    "avgFrameMs": 11.4,
    "p95FrameMs": 14.2,
    "drawCalls": 84,
    "triangles": 120000,
    "heapMB": 310.5
  }
}
```

Требования валидатора: `version: 1`; `editMode`/`playMode` — непустой `command`, `passed >= 1`, `failed === 0`; `build.target`, `build.stripping` (для WebGL — `High`), `build.outputPath` — существующая папка внутри проекта со стартовыми файлами билда; `metrics.avgFrameMs`, `drawCalls`, `triangles`, `heapMB` > 0 (`p95FrameMs` опционален); PNG `GameDesign/previews/ui-menu.png` и `ui-hud.png` должны быть реальными скриншотами. Реальные числа — только из прогона на release-билде, не из Editor.

### 5.3. `GameDesign/perf-report.json` (пишет `check-unity-evidence.mjs --write-perf-report`, читает `check-game-contracts.mjs`)

```json
{
  "measuredAt": "2026-01-01T12:05:00.000Z",
  "environment": "Unity WebGL High stripping build evidence",
  "phase": "playing",
  "source": "unity-evidence",
  "avgFrameMs": 11.4,
  "p95FrameMs": 14.2,
  "drawCalls": 84,
  "triangles": 120000,
  "heapMB": 310.5,
  "initialBundleBytes": 18432000,
  "buildHash": "<sha256 hex каталога билда>"
}
```

Сверка с `contracts.perfQa.metrics` (`frameMs`, `heapMB`, `drawCalls`, `triangles`, `initialBundleBytes`): фактические значения не выше контрактных; `initialBundleBytes` и `buildHash` совпадают с реальным билдом; превышение `avgFrameMs > frameMs` допускается только с `deviationReason`, дословно записанным и подтверждённым в `decisions.md`.

---

## 6. Чек-лист активации стека (новый проект)

1. `node scripts/unity-game-pipeline/bootstrap-unity-project.mjs --target <dir> --title "<Title>" --unity G:\UnityHub\6000.3.24f1\Editor\Unity.exe` (резолв пакетов один раз в batchmode при создании).
2. Проверить `Packages/manifest.json`: все пины из `agent-stack.md` «Точные UPM-пины»; `com.unity.inputsystem` отсутствует; `activeInputHandler: 0`.
3. MemoryPack: NuGet-DLL (`MemoryPack`, `MemoryPack.Core`, `MemoryPack.Generator`, `System.Collections.Immutable 6.0.0`, `System.Runtime.CompilerServices.Unsafe 6.0.0`) в `Assets/Packages/`; `VContainer.SourceGenerator` DLL — в `Assets/Plugins/` + label `RoslynAnalyzer`; `.meta` не писать вручную, PluginImporter настроить после импорта.
4. GamePush SDK `2.02.0` — шаг активации: перенести плагином в `Assets/Plugins/GamePush` (не UPM), поле `saveDataBase64` объявить в кабинете для релиза.
5. Открыть Editor, выполнить `./Tools/unity-cli.ps1 editor menu "Tools/Stack/Apply Stack Settings"` (`StackSetup` в `Assets/Game/GameKit/Editor`) и проверить `Assets/link.xml` (без `Unity.InputSystem`).
6. Прогнать EditMode (`GameKit` + проектные тесты) и зафиксировать доказательства в `unity-evidence.json` (режим A).
7. Только после этого — геймплей по правилам `agent-stack.md` §5.

---

## 7. Формат отчёта агента (обязательный минимум)

- Что изменено: файлы/папки.
- Чем проверено: точная команда → exit code → counts (например `node --test ...`: passed/failed; Unity `editor tests`: EditMode 12 passed / 0 failed). Числа — из вывода, не из ожиданий.
- Что не проверено и почему (например Editor не запускался, живой PlayMode не прогонялся).
- При конфликте с ТЗ/гейтом — какой пункт, что сделано, ссылка на правило.
