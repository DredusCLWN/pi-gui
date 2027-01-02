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

### Procedures, gates and review

- **`procedure_notes` tool.** The agent can list, select and record verified procedure
  recipes stored in the existing project-notes store. Replay is explicit only
  (`select` requires `explicit: true`); a request closed by a passing verification
  compiles or updates its procedure automatically.
- **Typecheck gate after TypeScript edits.** When the workspace declares a `typecheck`
  script and `.ts/.tsx` files were edited, a passing test or build is no longer enough:
  the completion gate asks once for a typecheck. Baseline failures (missing toolchain,
  pre-existing errors) are reported, not chased.
- **Opt-in `review_diff`.** A deferred, read-only fresh-eyes review of the current git
  diff by a subagent; it only runs when the model calls it on an explicit request,
  includes untracked new files, returns findings to the parent and never edits the
  workspace.
- **Addressable compaction anchors.** Compaction summaries list the last originals by
  id (entry id, tool-call id) without copying their bodies, so the agent can
  dereference a fragment instead of relying on a paraphrase.

### Context routing and orchestration

- **Role/phase context packs.** Child threads and research subagents receive a bounded
  context pack (goal, constraints, recent decisions, relevant anchors) instead of the
  raw parent transcript; research stays read-only through a phase-routed tool set.
- **Subagent routing by phase.** Subagent settings resolve per phase (`research`,
  `child-thread`, `verification`): the model/thinking target and allowed tools follow
  the phase, and the existing parallel-slot limiter is reused instead of a second
  queue.
- **Deterministic check planning.** `selectVerificationPlan` picks the declared
  project checks for the changed files and shares the verification cache with
  `project_verify` and the goal verifier, so the same command is not re-run inside one
  session.
- **Single orchestration DAG plan.** The desktop plan module (`planOrchestration`) is
  the only dependency plan for child-thread steps; the duplicated driver-side copy was
  removed.
- **Phase-routed research tools.** `delegate_research` runs the nested session with
  only the read-only tool set allowed for the research phase (a hidden limiter pins
  it even when the model asks for more).

### Agent evaluation suite

- **Core tasks T22–T31.** Ten new non-benchmark tasks with hidden assertions, fixture
  generators and paired runs; eight duplicative old tasks were removed (23 active).
  The runner now supports `--level`, `--arm plain|pigui` and a default token budget
  (`--maxTokens`, 250 000 by default), and keeps session logs outside the agent's
  workspace so the agent cannot read its own transcript.
- **Cost reporting.** Result rows split `input/cacheRead/output/wallMs`, expose
  `perModel` medians, cache-hit rate and procedure hits/fallbacks.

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

- **Usage card splits tokens.** The context card tooltip shows input, output and
  cache-read tokens separately, and the daily heatmap tooltip shows the cache-read
  share.
- **Rendering fixes.** Numbered lists starting above 1 after a label render correctly,
  provider context usage survives timeout retries, and the native browser view is
  hidden while modal dialogs are open.

### Before release

- `pnpm check` passed: format, lint (`--max-warnings 0`), architecture guards,
  typecheck, baseline (guards 120, pi-sdk-driver 979 passed / 2 skipped, catalogs,
  extension-ui, extension examples, release helpers 32, game pipeline 79, desktop
  unit 613 passed / 3 skipped).
- `pnpm verify:release-version` and `pnpm verify:release-config` are valid for 1.4.6.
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

### Процедуры, гейты и ревью

- **Инструмент `procedure_notes`.** Агент может смотреть, выбирать и записывать
  проверенные процедуры-рецепты в существующем хранилище заметок проекта. Повтор
  только явный (`select` требует `explicit: true`); запрос, закрытый успешной
  проверкой, автоматически компилирует или обновляет свою процедуру.
- **Typecheck-гейт после правок TypeScript.** Если в проекте объявлен скрипт
  `typecheck` и правились `.ts/.tsx`, прошедшего теста или сборки уже недостаточно:
  гейт завершения один раз просит typecheck. Baseline-падения (нет тулчейна,
  предсуществующие ошибки) сообщаются, а не «догоняются».
- **Опциональный `review_diff`.** Отложенный read-only-обзор текущего git-диффа
  субагентом «свежими глазами»; запускается только при явном вызове моделью,
  включает новые неотслеживаемые файлы, возвращает находки родителю и никогда не
  меняет рабочую папку.
- **Адресуемые якоря сжатия.** Саммари compaction перечисляет последние оригиналы
  по id (id записи, id вызова инструмента) без копирования тел, чтобы агент мог
  разыменовать фрагмент, а не полагаться на пересказ.

### Маршрутизация контекста и оркестрация

- **Контекст-паки по ролям и фазам.** Дочерние треды и research-субагенты получают
  ограниченный контекст-пак (цель, ограничения, последние решения, релевантные
  якоря) вместо сырого родительского транскрипта; research остаётся read-only
  благодаря набору инструментов, привязанному к фазе.
- **Маршрутизация субагента по фазам.** Настройки субагентов разрешаются по фазе
  (`research`, `child-thread`, `verification`): модель/уровень мышления и
  разрешённые инструменты следуют фазе, а существующий лимит параллельных слотов
  переиспользуется, а не дублируется.
- **Детерминированное планирование проверок.** `selectVerificationPlan` выбирает
  объявленные в проекте проверки для изменённых файлов и делит кэш проверок с
  `project_verify` и верификатором цели, так что одна команда не перезапускается
  внутри сессии.
- **Единый DAG-план оркестрации.** Модуль плана в desktop (`planOrchestration`) —
  единственный план зависимостей шагов дочерних тредов; дублирующая копия в
  драйвере удалена.
- **Инструменты research по фазе.** `delegate_research` запускает вложенную сессию
  только с read-only-набором, разрешённым для фазы research (скрытый лимитер
  удерживает его, даже если модель просит больше).

### Набор оценки агента

- **Core-задачи T22–T31.** Десять новых не-бенчмарк задач со скрытыми проверками,
  генераторами фикстур и парными прогонами; восемь дублирующих старых задач удалены
  (активных 23). Раннер поддерживает `--level`, `--arm plain|pigui` и бюджет
  токенов по умолчанию (`--maxTokens`, 250 000), а логи сессий хранятся вне
  рабочей папки агента, чтобы он не мог прочитать собственный транскрипт.
- **Отчёт о стоимости.** Строки результата разделяют `input/cacheRead/output/wallMs`,
  дают медианы `perModel`, долю попаданий в кэш и счётчики попаданий/фолбэков
  процедур.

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

- **Карточка статистики разделяет токены.** Тултип карточки контекста показывает вход,
  выход и чтение кэша раздельно, а тултип дневной тепловой карты — долю чтения кэша.
- **Исправления рендеринга.** Нумерованные списки, начинающиеся выше 1 после ярлыка,
  отрисовываются верно, usage провайдера сохраняется при повторных попытках по
  таймауту, а нативный браузер скрывается, пока открыты модальные диалоги.

### Проверка

- `pnpm check` прошёл: форматирование, lint (`--max-warnings 0`), архитектурные
  guard'ы, typecheck, базовый набор (guards 120, pi-sdk-driver 979 прошло / 2
  пропущено, catalogs, extension-ui, extension examples, release helpers 32,
  game pipeline 79, desktop unit 613 прошло / 3 пропущено).
- `pnpm verify:release-version` и `pnpm verify:release-config` валидны для 1.4.6.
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
