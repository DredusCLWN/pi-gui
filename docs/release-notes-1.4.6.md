# pi-gui 1.4.6

[English](#english) В· [Русский](#русский)

## English

pi-gui 1.4.6 is an agent-capability release: a goal can now be backed by a real
harness-run verification, limited by a token budget and a wall-clock deadline, and
stopped when it loops on the same reply; the agent can record and replay verified
procedures, asks for a typecheck after TypeScript edits, offers an opt-in fresh-eyes
review of the diff, and computer use reports an advisory stall signal. The process
usage card also splits input, output and cache-read tokens.

### Goal loop

- **Optional verifier bound to the goal.** `/goal verify:<build|test|typecheck|lint> <task>`
  stores the check in the goal state. At the natural stop point the harness runs it
  through the existing permissions, sandbox and verification cache; a failure is passed
  to the next turn as evidence, a pass is recorded, and `goal_status complete` is
  rejected until the check passes. A check that cannot start blocks the goal instead of
  looping.
- **Token budget and wall-clock deadline.** `/goal tokens:<n>` counts Pi usage
  (input + output + cache read, cache reads tracked separately); `/goal deadline:<ISO time|+30m|+2h>`
  sets an absolute deadline independent of the active-time timer. When either is
  exhausted the model gets one wrap-up turn with tools blocked, then the goal pauses
  with `pauseKind: "budget"`. A budget never completes a goal automatically.
- **Repeated replies stop the loop.** Three identical tool-free final replies in a row
  block the goal with a clear reason; different short replies and tool-using turns are
  not treated as repeats.
- **Byte-stable goal prompt.** Volatile goal state (token counters, deadline, remaining
  time, verifier pass time) stays out of the rendered prompt surface: a regression test
  asserts two renders are byte-identical and that none of those fields leak into the
  prefix, so the prompt cache is not invalidated turn to turn.

### Procedures, gates and review

- **`procedure_notes` tool.** The agent can list, select and record verified procedure
  recipes stored in the existing project-notes store. Replay is explicit only
  (`select` requires `explicit: true`); a request closed by a passing verification
  compiles or updates its procedure automatically.
- **Procedure library rules.** Stored procedures resolve conflicts by intent key
  (newer wins), a proposed procedure passes a gate that replays the fixed verification
  set (any regression or missing task rejects it and rolls back to the prior record),
  confidence is the deterministic share of successful replays, and stale records are
  not selected; when nothing fresh matches, the agent falls back to normal behaviour.
- **Typecheck gate after TypeScript edits.** When the workspace declares a `typecheck`
  script and `.ts/.tsx` files were edited, a passing test or build is no longer enough:
  the completion gate injects one `pi-gui.typecheck-gate` reminder per user request.
  Baseline failures (missing toolchain, pre-existing errors) are reported, not chased —
  the reminder says to run typecheck once and not to install packages. The same rule
  applies to loopback and cloud models.
- **Opt-in `review_diff`.** A deferred, non-default tool registered as a hidden
  extension; it only runs when the model calls it on an explicit request. It reads
  `git diff --no-color HEAD` plus untracked new files, builds a bounded prompt (diff
  truncated at 12 000 chars, report at 4 000), runs a fresh read-only subagent through
  the shared slot limiter and deadline, returns findings to the parent and never edits
  the workspace.
- **Addressable compaction anchors.** Compaction summaries list the last originals by
  id (entry id, tool-call id, character size) without copying their bodies; the last
  eight anchors of the branch up to the cutoff are listed and `resolveContextAnchor`
  dereferences one on demand (capped at 8 000 chars). Nothing is duplicated — the
  native branch stays the source of truth.

### Context routing and orchestration

- **Role/phase context packs.** Child threads and research subagents receive a bounded
  context pack (goal, constraints, recent decisions, relevant anchors) instead of the
  raw parent transcript; research stays read-only through a phase-routed tool set. The
  child-thread pack is added on the desktop side around the spawn prompt, and a
  dedicated subpath export (`@pi-gui/pi-sdk-driver/subagent-settings`) lets Electron
  unit tests load the pack without pulling the Pi SDK runtime.
- **Research handoff card.** `delegate_research` builds a deterministic, size-capped
  card from the parent state — task, evidence paths, read-only constraints, report
  format and optional token budget — with no model call, and the nested session runs
  in a temp directory so the user's chat list stays clean.
- **Subagent routing by phase.** Subagent settings resolve per phase (`research`,
  `child-thread`, `verification`) through `routeSubagentTarget`: the model/thinking
  target and allowed tools follow the phase, the parallel cap is clamped by the shared
  helper, and the existing slot limiter is reused instead of a second queue.
- **Deterministic check planning.** `declaredProjectChecks` reads only checks the
  project actually declares, `selectVerificationPlan` picks the relevant ones for the
  changed files, `runProjectCheck` runs them, and one `VerificationCheckCache` is now
  shared between `project_verify` and the goal verifier, so the same command is not
  re-run inside one session.
- **Single orchestration DAG plan.** The desktop plan module (`planOrchestration`) is
  the only dependency plan for child-thread steps; the duplicated driver-side
  `context-dag.ts` was removed.
- **Phase-routed research tools.** `delegate_research` runs the nested session with
  only the read-only tool set allowed for the research phase (`read`, `grep`, `find`,
  `ls`, `project_pointers`, `project_verify`) pinned by a hidden limiter even when the
  model asks for more.

### Agent evaluation suite

- **Core tasks T22–T31.** Ten new non-benchmark tasks with hidden grader assertions
  outside the workspace (Python bug fix, exact Rust edit, git merge conflict in the
  terminal, library from a spec, SQLite migration, streaming log report, four-layer
  monorepo setting, visual UI fix by description, CLI by spec, CRUD service by spec);
  eight duplicative old tasks were removed (T03, T04, T06, T09, T10, T11, T13, T19;
  23 active). Suite version 9.
- **Runner options.** `--level all|core|desktop` (the `desktop` level is reserved for
  Electron-surface tasks), `--arm plain|pigui` (the `pigui` arm loads the shipped
  `procedure_notes` and `project_verify` extensions through `arms/pigui-arm.mjs`; the
  arm is part of the cell key), and `--maxTokens` with a 250 000 default (`0`
  disables it; a cell over budget is a failure with `token budget exceeded`). Session
  logs live outside the agent's workspace so the agent cannot read its own transcript.
  `--tasks`, `--reps`, `--keep`, `--agentTimeout`, `--out` and `--model` work as
  before.
- **Fixtures, graders and guidance.** Deterministic fixture generators for
  `sqlite-migrate`, `logs-jsonl` and `termconflict`, hidden-assertion graders, T28/T29
  graders accept equivalent contracts (a toggle may return the updated settings or the
  preload result; an ellipsis only matters with nowrap), T02 matches `amount`
  case-insensitively, T24 ignores untracked harness files; the suite guidance adds a
  short-final-answer rule, forbids `npm install` for UI checks in the sandbox and
  reminds not to read harness files. Playwright-backed checks and the app-test runner
  locate any installed chromium revision instead of hardcoding one. Task-suite fixtures
  are excluded from Prettier and ESLint because they are deliberately broken inputs
  (merge markers, buggy CSS/JS), not repository source.
- **Cost reporting.** Result rows split `input/cacheRead/output/wallMs`, expose
  `perModel` medians, cache-hit rate and procedure hits/fallbacks; `cost-summary.mjs`
  formats the split (with cache-hit rate and procedure counts) and
  `session-procedures.mjs` counts procedure outcomes per session.
- **Paired runs.** Single paired runs (plain vs pigui arm) on the local
  `strata/nemochonk-gsq-rco-iq3_xxs` and cloud `opencode1/deepseek-v4.1-flash`: 23/23
  pass in every arm; average tokens per cell 55 216 plain vs 43 137 pigui locally and
  24 864 vs 25 694 on cloud, average wall time 70 s vs 63 s locally and 20 s vs 21 s on
  cloud. These are single-run observations, not a benchmark.

### Unity game pipeline

- **Legacy input stack for new projects.** New Unity projects use the legacy Input
  Manager (`activeInputHandler: 0`) without `com.unity.inputsystem`: GameKit ships
  `IGameInput`/`LegacyGameInput`/`ILegacyInputSource`, Pad `*` axes in `InputManager`,
  `VContainer` starter scopes and a `StackSetup` editor step. Existing projects keep
  their current input; the Input System is allowed only with the adapter and
  provenance. Bootstrap rejects an Input System manifest and missing VContainer/Pad
  axes.
- **Agent workbook and CLI entry.** The unity-game-production skill gains an agent
  workbook (task routing, environment/CLI, modes A/B, evidence/perf templates, stack
  activation checklist) and the template ships `Tools/unity-cli.ps1` with its docs,
  a full UPM pin set, `StackSetup` and `link.xml` without `Unity.InputSystem`.
- **Tests and docs.** GameKit EditMode tests cover the legacy input adapter and the
  DI scopes; pipeline bootstrap tests validate the manifest, `activeInputHandler: 0`,
  the Pad axes and the VContainer scopes; `docs/unity-stack-input-and-di.md` records
  the input/DI contract, and the `unity-mcp-skill` carries a mandatory PIGUI adaptation
  block.

### Computer use

- **Advisory stall signal.** After an action the controller compares visual
  fingerprints (threshold 0.02, separate from goal-check thresholds) and reports
  `progress.changed`, `unchangedStreak`, `repeatCount`; after two unchanged actions the
  tool result carries a `stall` hint proposing `observe` or another approach. It never
  blocks the action and does not change goal verification.
- **GUI completion reminder.** If a `computer_use` action changed the window and the
  turn ends without a passing `computer_use` verification afterwards, the completion
  gate asks once whether the goal is verified or the change is only a step.
- **Adaptive thinking reacts to stalls.** With the `adaptive-thinking` flag on, a stall
  signal raises the thinking level by one supported step, like a failed tool result.

### Cost visibility and fixes

- **Usage card splits tokens.** The cache-weighted stat tooltip adds a raw split line
  (`input · output · cache read`, localized en/ru) next to the cache-share percent; the
  split is omitted when any contributing day lacks raw input/output counts. The daily
  heatmap cell tooltip shows that day's cache-read share of tokens.
- **Usage data model.** Per-day usage now keeps raw input/output per model alongside
  the weighted sum, with pure helpers for the split, its sum and the cache share.
- **Rendering fixes.** Numbered lists starting above 1 after a label render correctly
  in messages and in the Files markdown preview, provider context usage survives
  timeout retries (the pi patch only invalidates usage for edits at or before the
  usage entry), and the native browser view is hidden while modal dialogs are open.

### Before release

- `pnpm check` passed: format, lint (`--max-warnings 0`), architecture guards,
  typecheck, baseline (guards 120, pi-sdk-driver 979 passed / 2 skipped, catalogs,
  extension-ui, extension examples, release helpers 32, game pipeline 79, desktop
  unit 613 passed / 3 skipped).
- `pnpm verify:release-version` and `pnpm verify:release-config` are valid for 1.4.6.
- Design notes recorded in `docs/`: persistent goal harness analysis, memory/context
  routing analysis, self-learning harness roadmap, Modulator and SkyCUA adoption
  analyses, and the Unity stack input/DI contract.
- Cloud-model run of the new features (`opencode1/deepseek-v4.1-flash` through the real
  driver): the typecheck gate fired and the agent ran typecheck; `review_diff` ran on
  an explicit request and left the workspace unchanged.
- Not repeated for this release: the full Electron core suite and packaged
  `package:win:dir` / `packaged-smoke` / `packaged-terminal` runs, and runs with a real
  local provider.
- Release artifacts were built and published locally (`pnpm release:win`) because
  GitHub Actions are not run on this fork; the release `v1.4.6` carries
  `pi-gui-1.4.6-x64-setup.exe`, `pi-gui-1.4.6-x64-portable.exe`, both blockmaps and
  `latest.yml`, with digests matching the local build.

## Русский

pi-gui 1.4.6 — релиз возможностей агента: цель можно подкрепить настоящей проверкой,
запускаемой харнессом, ограничить бюджетом токенов и абсолютным дедлайном и остановить,
если она зациклилась на одном ответе; агент умеет записывать и воспроизводить
проверенные процедуры, просит typecheck после правок TypeScript, предлагает
опциональное ревью диффа «свежими глазами», а computer use сообщает совещательный
сигнал застоя. Карточка статистики также раздельно показывает вход, выход и чтение
кэша.

### Цикл цели

- **Опциональный верификатор цели.** `/goal verify:<build|test|typecheck|lint> <задача>`
  сохраняет проверку в состоянии цели. В естественной точке остановки харнесс
  запускает её через существующие разрешения, песочницу и кэш проверок; падение
  передаётся следующему ходу как доказательство, проход фиксируется, а
  `goal_status complete` отклоняется до прохождения проверки. Проверка, которая не
  может стартовать, блокирует цель вместо зацикливания.
- **Бюджет токенов и абсолютный дедлайн.** `/goal tokens:<n>` считает usage Pi
  (вход + выход + чтение кэша, кэш учитывается отдельно);
  `/goal deadline:<ISO|+30m|+2h>` задаёт абсолютный дедлайн независимо от таймера
  активного времени. При исчерпании модель получает один завершающий ход с
  заблокированными инструментами, затем цель встаёт на паузу с
  `pauseKind: "budget"`. Бюджет никогда не завершает цель автоматически.
- **Повторяющиеся ответы останавливают цикл.** Три одинаковых финальных ответа без
  вызовов инструментов подряд блокируют цель с понятной причиной; разные короткие
  ответы и ходы с инструментами повтором не считаются.
- **Байт-стабильный промпт цели.** Волатильное состояние цели (счётчики токенов,
  дедлайн, оставшееся время, время прохождения верификатора) не попадает в
  отрендеренную поверхность промпта: регрессионный тест требует, чтобы два рендера
  были байт-идентичны и ни одно из этих полей не утекало в префикс — так кэш
  промпта не сбрасывается от хода к ходу.

### Процедуры, гейты и ревью

- **Инструмент `procedure_notes`.** Агент может смотреть, выбирать и записывать
  проверенные процедуры-рецепты в существующем хранилище заметок проекта. Повтор
  только явный (`select` требует `explicit: true`); запрос, закрытый успешной
  проверкой, автоматически компилирует или обновляет свою процедуру.
- **Правила библиотеки процедур.** Конфликты записей разрешаются по ключу намерения
  (новее побеждает), предложенная процедура проходит гейт с прогоном фиксированного
  набора проверок (регрессия или пропущенная задача отклоняет её и откатывает к
  прошлой записи), уверенность — детерминированная доля успешных повторов, а
  устаревшие записи не выбираются; если свежего совпадения нет, агент
  возвращается к обычному поведению.
- **Typecheck-гейт после правок TypeScript.** Если в проекте объявлен скрипт
  `typecheck` и правились `.ts/.tsx`, прошедшего теста или сборки уже недостаточно:
  гейт завершения один раз на пользовательский запрос вставляет напоминание
  `pi-gui.typecheck-gate`. Baseline-падения (нет тулчейна, предсуществующие ошибки)
  сообщаются, а не «догоняются» — напоминание просит запустить typecheck один раз и
  не ставить пакеты. Правило одинаково для локальных и облачных моделей.
- **Опциональный `review_diff`.** Отложенный инструмент не по умолчанию,
  зарегистрированный как скрытое расширение; запускается только при явном вызове
  моделью. Читает `git diff --no-color HEAD` плюс новые неотслеживаемые файлы,
  строит ограниченный промпт (дифф обрезается на 12 000 символах, отчёт — на 4 000),
  запускает свежий read-only-субагент через общий лимитер слотов и дедлайн,
  возвращает находки родителю и никогда не меняет рабочую папку.
- **Адресуемые якоря сжатия.** Саммари compaction перечисляет последние оригиналы
  по id (id записи, id вызова инструмента, размер в символах) без копирования тел;
  перечисляются последние восемь якорей ветки до отсечки, а `resolveContextAnchor`
  разыменовывает нужный по запросу (не более 8 000 символов). Ничего не
  дублируется — нативная ветка остаётся источником истины.

### Маршрутизация контекста и оркестрация

- **Контекст-паки по ролям и фазам.** Дочерние треды и research-субагенты получают
  ограниченный контекст-пак (цель, ограничения, последние решения, релевантные
  якоря) вместо сырого родительского транскрипта; research остаётся read-only
  благодаря набору инструментов, привязанному к фазе. Пак для дочернего треда
  добавляется на стороне desktop вокруг промпта запуска, а отдельный подпуть-экспорт
  (`@pi-gui/pi-sdk-driver/subagent-settings`) позволяет Electron unit-тестам
  загрузить пак без рантайма Pi SDK.
- **Карточка research-handoff.** `delegate_research` строит детерминированную
  ограниченную карточку из состояния родителя — задача, пути-доказательства,
  read-only-ограничения, формат отчёта и опциональный бюджет токенов — без вызова
  модели; вложенная сессия живёт во временной папке, чтобы список чатов
  пользователя оставался чистым.
- **Маршрутизация субагента по фазам.** Настройки субагентов разрешаются по фазе
  (`research`, `child-thread`, `verification`) через `routeSubagentTarget`:
  модель/уровень мышления и разрешённые инструменты следуют фазе, лимит
  параллельных слотов ограничивается общим помощником, а существующий лимитер
  слотов переиспользуется, а не дублируется.
- **Детерминированное планирование проверок.** `declaredProjectChecks` читает
  только реально объявленные в проекте проверки, `selectVerificationPlan` выбирает
  нужные для изменённых файлов, `runProjectCheck` их запускает, а единый
  `VerificationCheckCache` теперь общий для `project_verify` и верификатора цели,
  так что одна команда не перезапускается внутри сессии.
- **Единый DAG-план оркестрации.** Модуль плана в desktop (`planOrchestration`) —
  единственный план зависимостей шагов дочерних тредов; дублирующая копия
  `context-dag.ts` в драйвере удалена.
- **Инструменты research по фазе.** `delegate_research` запускает вложенную сессию
  только с read-only-набором, разрешённым для фазы research (`read`, `grep`, `find`,
  `ls`, `project_pointers`, `project_verify`), который удерживает скрытый лимитер,
  даже если модель просит больше.

### Набор оценки агента

- **Core-задачи T22–T31.** Десять новых не-бенчмарк задач со скрытыми
  проверками-ассертами вне рабочей папки (баг в Python, точная правка Rust,
  git-конфликт слияния в терминале, библиотека по спецификации, миграция SQLite,
  отчёт по потоку логов, настройка четырёхслойного монорепо, визуальный фикс UI по
  описанию, CLI по спецификации, CRUD-сервис по спецификации); восемь дублирующих
  старых задач удалены (T03, T04, T06, T09, T10, T11, T13, T19; активных 23).
  Версия набора — 9.
- **Опции раннера.** `--level all|core|desktop` (уровень `desktop` зарезервирован
  под Electron-задачи), `--arm plain|pigui` (arm `pigui` загружает поставляемые
  расширения `procedure_notes` и `project_verify` через `arms/pigui-arm.mjs`; arm
  входит в ключ ячейки) и `--maxTokens` со значением по умолчанию 250 000 (`0`
  отключает; ячейка сверх бюджета — падение с причиной `token budget exceeded`).
  Логи сессий лежат вне рабочей папки агента, чтобы он не мог прочитать свой
  транскрипт. `--tasks`, `--reps`, `--keep`, `--agentTimeout`, `--out` и `--model`
  работают как раньше.
- **Фикстуры, грейдеры и guidance.** Детерминированные генераторы фикстур для
  `sqlite-migrate`, `logs-jsonl` и `termconflict`, грейдеры со скрытыми ассертами,
  грейдеры T28/T29 принимают эквивалентные контракты (toggle может вернуть как
  обновлённые настройки, так и результат preload; `ellipsis` важен только при
  `nowrap`), T02 ищет `amount` без учёта регистра, T24 игнорирует неотслеживаемые
  файлы харнесса; в guidance набора добавлено правило короткого финального ответа,
  запрет `npm install` для проверки UI в песочнице и напоминание не читать файлы
  харнесса. Playwright-проверки и раннер app-test находят любую установленную
  ревизию chromium вместо жёстко прописанной. Фикстуры набора задач исключены из
  Prettier и ESLint, потому что это намеренно сломанные входы (маркеры конфликта,
  битые CSS/JS), а не исходники репозитория.
- **Отчёт о стоимости.** Строки результата разделяют `input/cacheRead/output/wallMs`,
  дают медианы `perModel`, долю попаданий в кэш и счётчики попаданий/фолбэков
  процедур; `cost-summary.mjs` форматирует разбивку (с долей кэша и счётчиками
  процедур), а `session-procedures.mjs` считает исходы процедур по сессиям.
- **Парные прогоны.** Одиночные парные прогоны (arm plain vs pigui) на локальной
  `strata/nemochonk-gsq-rco-iq3_xxs` и облачной `opencode1/deepseek-v4.1-flash`:
  23/23 прохождений в каждом arm; средние токены на ячейку 55 216 plain против
  43 137 pigui локально и 24 864 против 25 694 в облаке, среднее время 70 с против
  63 с локально и 20 с против 21 с в облаке. Это одиночные наблюдения, а не
  бенчмарк.

### Unity-пайплайн

- **Стек legacy-ввода для новых проектов.** Новые Unity-проекты используют legacy
  Input Manager (`activeInputHandler: 0`) без `com.unity.inputsystem`: GameKit несёт
  `IGameInput`/`LegacyGameInput`/`ILegacyInputSource`, оси `Pad *` в `InputManager`,
  стартовые `VContainer`-скоупы и editor-шаг `StackSetup`. Существующие проекты
  сохраняют текущий ввод; Input System допустим только с адаптером и provenance.
  Bootstrap отклоняет Input System-манифест и отсутствие VContainer/Pad-осей.
- **Agent-workbook и CLI-вход.** Skill unity-game-production получает
  agent-workbook (маршрутизация задач, окружение/CLI, режимы A/B, шаблоны
  доказательств и перф-отчётов, чек-лист активации стека), а шаблон поставляет
  `Tools/unity-cli.ps1` с документацией, полный набор UPM-пинов, `StackSetup` и
  `link.xml` без `Unity.InputSystem`.
- **Тесты и документация.** EditMode-тесты GameKit покрывают legacy-адаптер ввода и
  DI-скоупы; bootstrap-тесты пайплайна проверяют манифест, `activeInputHandler: 0`,
  оси Pad и VContainer-скоупы; `docs/unity-stack-input-and-di.md` фиксирует
  контракт ввода/DI, а `unity-mcp-skill` несёт обязательный блок адаптации PIGUI.

### Computer use

- **Совещательный сигнал застоя.** После действия контроллер сравнивает визуальные
  отпечатки (порог 0.02, отдельно от порогов проверки цели) и сообщает
  `progress.changed`, `unchangedStreak`, `repeatCount`; после двух неизменных
  действий результат вызова несёт подсказку `stall` с предложением `observe` или
  другого подхода. Он не блокирует действие и не меняет проверку цели.
- **Напоминание о проверке GUI.** Если действие `computer_use` изменило окно, а ход
  завершился без успешной проверки `computer_use` после него, гейт завершения один
  раз спрашивает: цель подтверждена или изменение — лишь шаг.
- **Adaptive thinking реагирует на застой.** При включённом флаге `adaptive-thinking`
  сигнал застоя повышает уровень мышления на один поддерживаемый шаг, как и
  неуспешный результат инструмента.

### Видимость стоимости и исправления

- **Карточка статистики разделяет токены.** Тултип карточки cache-weighted
  добавляет строку сырой разбивки (`ввод · вывод · чтение кэша`, локализовано en/ru)
  рядом с долей чтения кэша; разбивка опускается, если у какого-то из дней нет
  сырых счётчиков входа/выхода. Тултип ячейки дневной тепловой карты показывает
  долю чтения кэша за этот день.
- **Модель данных статистики.** Дневной usage теперь хранит сырые input/output по
  модели рядом со взвешенной суммой, с чистыми помощниками для разбивки, её суммы и
  доли кэша.
- **Исправления рендеринга.** Нумерованные списки, начинающиеся выше 1 после ярлыка,
  отрисовываются верно в сообщениях и в markdown-превью вкладки Files, usage
  провайдера сохраняется при повторных попытках по таймауту (патч pi инвалидирует
  usage только для правок на или до записи usage), а нативный браузер скрывается,
  пока открыты модальные диалоги.

### Проверка

- `pnpm check` прошёл: форматирование, lint (`--max-warnings 0`), архитектурные
  guard'ы, typecheck, базовый набор (guards 120, pi-sdk-driver 979 прошло / 2
  пропущено, catalogs, extension-ui, extension examples, release helpers 32,
  game pipeline 79, desktop unit 613 прошло / 3 пропущено).
- `pnpm verify:release-version` и `pnpm verify:release-config` валидны для 1.4.6.
- Записанные в `docs/` проектные заметки: анализ persistent goal harness,
  анализ маршрутизации памяти/контекста, roadmap self-learning harness, анализы
  внедрения Modulator и SkyCUA и контракт ввода/DI Unity-стека.
- Облачный прогон новых возможностей (`opencode1/deepseek-v4.1-flash` через реальный
  драйвер): typecheck-гейт сработал, и агент запустил typecheck; `review_diff`
  выполнился по явному запросу и не изменил рабочую папку.
- Для этого релиза не повторялись: полный Electron core-suite, packaged-сборка
  `package:win:dir` / `packaged-smoke` / `packaged-terminal` и прогоны с реальным
  локальным провайдером.
- Артефакты собраны и опубликованы локально (`pnpm release:win`), потому что GitHub
  Actions на этом форке не запускаются; в релизе `v1.4.6` лежат
  `pi-gui-1.4.6-x64-setup.exe`, `pi-gui-1.4.6-x64-portable.exe`, их blockmap'ы и
  `latest.yml`, digest'ы совпадают с локальной сборкой.
