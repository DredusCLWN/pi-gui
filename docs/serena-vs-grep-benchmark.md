# Бенчмарк навигации по коду: Serena (LSP) vs текстовый поиск

Статус: **протокол эксперимента**. Результатов пока нет — заполняются в таблицу после прогонов.
Создан: 2026-11-30.

## Зачем

В видео «Какие советы по работе с ИИ-агентами уже устарели?» (Кирилл Сачков, 26.11.2026,
фрагмент 13:38–17:03) утверждается: семантические/графовые поисковики по коду (Graphiti,
Serena и т.п.) избыточны в ~99% проектов — обычный агентный поиск (grep + чтение файлов)
быстрее, дешевле и не рассинхронизируется. Проверяем это измеримо на нашем репо, а не на веру.

Гипотезы:

- **H1**: для задач «найти все ссылки / оценить последствия переименования / мёртвый код»
  символьная навигация (LSP) даёт выше точность и меньше лишнего контекста.
- **H2**: для задач «найти строковый контракт / обзоры / кросс-языковые связи» текстовый поиск
  не хуже или лучше, при этом дешевле в настройке.
- **H3 (следствие)**: если H1 подтверждается только на 1–2 типах задач, Serena оправдана как
  точечный инструмент для них, а не как дефолтная навигация.

## Терминологическая поправка

`find_symbol` — это инструмент Serena, поэтому пара «Serena vs Grep+find_symbol» некорректна.
Сравниваются две руки:

| Рука                    | Инструменты                                                                                                                                           | Смысл                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **A — Serena**          | `find_symbol`, `get_symbols_overview`, `find_referencing_symbols`, `find_implementations`, `search_for_pattern`, `find_file`, `list_dir`, `read_file` | LSP-символьная навигация (индекс строится языковым сервером на лету) |
| **B — Текстовый поиск** | Grep/Glob + Read (в основной сессии — `rg` через Bash)                                                                                                | «чистый» поиск, как в видео; без LSP и любых индексов                |

Смешивать инструменты внутри одного прогона нельзя: прогон считается провалом руки, если
агент вышел за whitelist (фиксируется в примечаниях).

## Условия честности

1. **Один и тот же снапшот репо.** Перед прогонами зафиксировать `git rev-parse HEAD` и дату.
   Сейчас в репо есть незакоммиченные изменения — ветку не переключать; все прогоны и
   верификация GT идут на одном состоянии рабочего дерева.
2. **Свежий контекст на каждый прогон** (новая сессия/субагент). Никаких наработок из
   предыдущих сценариев и никакой памяти о GT.
3. **Идентичный стартовый промпт** в обеих руках. Промпты сформулированы нейтрально, без
   подсказок, каким инструментом решать.
4. **Одна модель** в обеих руках. Нельзя гонять руку A в основной сессии, а руку B — на
   дешёвом субагенте с другой моделью.
5. **GT до прогонов.** Ground truth по каждому сценарию фиксируется отдельной сессией
   (обоими методами + ручная сверка по командам верификации из сценариев) до того, как
   стартуют соревновательные прогоны.
6. **Повторы**: 2 прогона на сценарий; если метрики расходятся более чем в 2 раза — третий.
   В таблицу идёт медиана.

## Метрики

| Метрика             | Как считать                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Корректность        | `1.0` — все пункты GT-чеклиста найдены, без лишних утверждений; `0.5` — найдена часть / есть заметный шум; `0` — неверный ответ |
| Вызовы инструментов | число tool-calls до финального ответа                                                                                           |
| Объём контекста     | суммарные символы, вернувшиеся инструментами (суррогат токенов: ≈/4)                                                            |
| Время               | wall-clock от старта до ответа                                                                                                  |
| Шум                 | ложные срабатывания (совпадения не по идентификатору: строки, комментарии, похожие имена), шт.                                  |
| Нарушение whitelist | да/нет                                                                                                                          |

Корректность первична: рука с большей метрикой экономии, но меньшей корректностью, проигрывает.

## Сценарии

Якоря проверены по рабочему дереву на момент создания файла. GT-команды пере-выполнять на
снапшоте прогона — номера строк могут уехать.

### S1. Определение и структура класса

- **Промпт**: «Найди класс SessionStateMap и перечисли все его публичные методы с сигнатурами
  (файл и строки).»
- **GT-чеклист**: класс в `apps/desktop/electron/conversation/session-state-map.ts:46`;
  полный список публичных методов без пропусков и без приватных.
- **Верификация**: `rg -n "class SessionStateMap" apps/desktop --type ts` + сравнение списка
  методов с фактическим телом класса.
- **Ожидание**: паритет или лёгкий перевес A (`get_symbols_overview` против чтения файла).

### S2. Все ссылки на класс (шум по похожим именам)

- **Промпт**: «Найди все места в коде, где используется класс SessionStateMap, кроме его
  определения. Для каждого — файл и строка.»
- **GT-чеклист**: как минимум `app-store.ts`, `app-store-composer.ts` (+ файл определения);
  ноль ложных срабатываний от переменных `sessionState*` (в `app-store.ts` ~199 вхождений
  подстроки).
- **Верификация**: `rg -n "\bSessionStateMap\b" apps/desktop --type ts`, вычесть определение,
  сверить каждый хит вручную.
- **Ожидание**: A должен выиграть по шуму; B рискует либо утонуть в `sessionState`, либо
  требовать лишних чтений для фильтрации.

### S3. Все вызовы пары функций

- **Промпт**: «Найди все вызовы функций appendUserMessage и appendAssistantDelta. Для каждого —
  файл, строка и вызывающий символ.»
- **GT-чеклист**: по рабочему дереву создателя протокола — хиты в `app-store-timeline.ts`,
  `app-store-composer.ts`, `app-store.ts`, `tests/unit/transcript-unchanged-identity.spec.ts`,
  `tests/unit/transcript-source-identity.spec.ts`; вызовы внутри самого определения не считать.
- **Верификация**: `rg -n "\b(appendUserMessage|appendAssistantDelta)\(" apps/desktop --type ts`.
- **Ожидание**: примерно паритет; у B риск — захвачены определения/импорты как «вызовы».

### S4. Единственный вызов через слой (контрольный)

- **Промпт**: «Найди определение функции registerDesktopIpc и все места её вызова. Перечисли
  ключи объекта опций, передаваемых при вызове.»
- **GT-чеклист**: определение `ipc/register-desktop-ipc.ts:254`; единственный вызов
  `electron/main.ts:~1088`; ключи соответствуют `RegisterDesktopIpcOptions`.
- **Верификация**: `rg -n "\bregisterDesktopIpc\b" apps/desktop --type ts`.
- **Ожидание**: паритет. Контроль на «дешёвой» задаче: если A не даёт преимущества там, где
  оно обещано теорией, это тоже результат.

### S5. Реализации интерфейса (структурная типизация)

- **Промпт**: «Найди все места, где создаётся объект, соответствующий интерфейсу
  DesktopIpcOwners или DesktopIpcCapabilities.»
- **GT-чеклист**: определяется на этапе GT (интерфейсы объявлены в
  `ipc/register-desktop-ipc.ts:187` и `:201`); заодно фиксируем, разрешает ли LSP TS-структурную
  типизацию вообще.
- **Верификация**: `rg -n "DesktopIpc(Owners|Capabilities)" apps/desktop --type ts` + ручной
  анализ объявлений и литералов.
- **Ожидание**: слабый результат обеих рук; A рискует вернуть пусто
  (`find_implementations` не работает для structural typing), B — завалиться шумом.
  Честная калибровка границ применимости.

### S6. Строковый контракт preload → renderer

- **Промпт**: «Main-process API доступен рендереру как window.piApp. Составь список методов
  window.piApp, реально вызываемых в коде рендерера (apps/desktop/src), с файлами и строками.»
- **GT-чеклист**: экспозиция `contextBridge.exposeInMainWorld("piApp", …)`
  (`electron/preload.ts:127`); список методов сверяется с фактическими `window.piApp.<method>`
  в `apps/desktop/src/**`; вызовы в `tests/**` не считать.
- **Верификация**: `rg -n "piApp\." apps/desktop/src` (учесть, что обращение пишется как
  `window.piApp.`).
- **Ожидание**: B выигрывает — строки и `window.*` LSP-резолвятся плохо или никак.
  Это сценарий из H2.

### S7. Обзор большого файла

- **Промпт**: «Дай структурный обзор apps/desktop/electron/application/app-store.ts: классы,
  методы, экспорты — по одному в строке, с назначением в одну строку.»
- **GT-чеклист**: ни один экспортированный символ файла не пропущен (файл ~5.4k строк);
  назначения не выдуманы.
- **Верификация**: `rg -n "^export" apps/desktop/electron/application/app-store.ts` + выборочная
  сверка методов класса.
- **Ожидание**: A (`get_symbols_overview`) должен дать полный список за 1 вызов; B — либо
  несколько Grep+Read, либо риск пропуска не-`export` членов.

### S8. Последствия переименования (алиасный импорт как ловушка)

- **Промпт**: «Мы переименовываем функцию createEmptyExtensionUiState. Составь полный список
  правок (файл:строка), которые нужно внести. Вхождения в импортах-алиасах, комментарии и
  строки пометь отдельно.»
- **GT-чеклист**: `session-state-map.ts:9` — алиасный импорт
  (`createEmptyExtensionUiState as createBaseExtensionUiState`); определение там же `:220`;
  использование в `app-store.ts:139` (импорт) и `:3556` (вызов). Пропуск алиаса = `0.5`.
- **Верификация**: `rg -n "\bcreateEmptyExtensionUiState\b" apps/desktop --type ts`.
- **Ожидание**: A должен различить ссылку-на-декларацию и переопределение-обёртку; B обязан
  читать каждый хит, чтобы не перепутать импорт и вызов. Проверка H1.

### S9. Мёртвый код

- **Промпт**: «Используется ли функция operationDuration за пределами файла
  app-store-timeline.ts? Ответ обоснуй полным списком всех обращений к ней.»
- **GT-чеклист**: все три обращения внутри `app-store-timeline.ts` (`:68`, `:69`, `:462`),
  определение `:484`; за пределами файла — ноль.
- **Верификация**: `rg -n "\boperationDuration\b" apps/desktop --type ts`.
- **Ожидание**: паритет по ответу; сравниваем стоимость (вызовы/токены) и уверенность
  вывода «удалить нельзя/можно».

### S10. Кросс-языковая связь (операционный, опциональный)

- **Промпт**: «C#-класс PiSandbox: где он определён и какие части репо с ним связаны
  (сборка, загрузка, конфиги)?»
- **GT-чеклист**: `apps/desktop/sandbox/windows/PiSandbox.cs`; сборка —
  `scripts/build-sandbox-helper.mjs`; потребители — Electron main (`platform/pi-sandbox-helper.ts`
  и что найдётся ещё на снапшоте).
- **Верификация**: `rg -n "PiSandbox" apps/desktop -g '!node_modules' -g '!out' -g '!dist'`.
- **Ожидание**: B выигрывает по умолчанию — TS-языковой сервер не покрывает C#; проверяет
  не подход, а покрытие руки A. Если у Serena нет C#-LSP, прогон фиксирует это как факт
  операционной цены «универсального» дефолта.

## Процедура прогона

1. Зафиксировать снапшот: `git rev-parse HEAD`, `git status --short | head`, дату.
2. Сессия GT: пройти все сценарии обеими руками, сверить с командами верификации, внести
   фактический GT в колонку «GT (факт)» таблицы результатов. Сессия GT не участвует в
   соревновательных прогонах.
3. Для каждого сценария: прогон A, затем прогон B (чередование A/B по сценариям — S1A,S1B,S2A,S2B…),
   каждый в свежем контексте с whitelist руки.
4. Сразу после прогона записать метрики в таблицу (числа из сесси, не по памяти).
5. Повторы и медианы — по правилу из «Условий честности».

Ограничение инструментов руки в свежей сессии задаётся промптом-контрактом и, где возможно,
выбором субагента с нужным набором инструментов (для B подходит Explore: Grep/Glob/Read).
При промпт-ограничении фиксировать в примечаниях, было ли нарушение (это мягкое ограничение —
известная погрешность протокола).

## GT (факт) на снапшоте faf8edd6d7a7e3bf3c508d6f600a22d3821ac108, 2026-11-30

Пути относительно `apps/desktop/`, если не указано иное.

- **S1**: класс `SessionStateMap` — `electron/conversation/session-state-map.ts:46`. Публичные методы (6): `prune` L82, `prunePersistedUiState` L134, `deleteSession` L159, `touchTranscript` L189, `evictTranscript` L194, `evictIdleTranscripts` L205. `allSessionKeys` L94 — `private`, в публичные не входит (уточнено по исходнику при оценивании пилота); плюс ~24 публичных поля.
- **S2**: не-определёнческие ссылки (4): `electron/conversation/app-store-composer.ts:38`, `:41`, `electron/application/app-store.ts:137` (импорты), `app-store.ts:286` (инстанцирование).
- **S3**: вызовы (5): `app-store.ts:3752` (`appendAssistantDelta`), `app-store-composer.ts:771`, `:817` (`appendUserMessage`), `tests/unit/transcript-source-identity.spec.ts:25`, `tests/unit/transcript-unchanged-identity.spec.ts:26` (`appendAssistantDelta`). Определения `app-store-timeline.ts:81/129` вызовами не считать.
- **S4**: определение `electron/ipc/register-desktop-ipc.ts:254`; единственный вызов `electron/main.ts:1088`; ключи опций: `windows`, `owners`, `capabilities` (owners: state, workbench, extensionViews, review, workspace, projects, conversation, orchestration, scheduledTasks, settings, composerDraftFlush).
- **S5**: литералы создания: `main.ts:1090` (owners), `main.ts:1115` (capabilities). Прочие вхождения (`:187`, `:201`, `:246`, `:247`, `:1106`, `:1205`) — типовые позиции, не создания.
- **S6**: 72 метода (список ниже). Область GT: прямые `window.piApp.*` и локальные алиасы `api`/`piApi`/`desktopApi` (включая `?.`); вызовы методов через пропсы компонентов не входят. Оценка: `1.0` при ≥68/72, `0.5` при 45–67, `0` ниже; выдуманные методы — минус.
  Список: addMcpServer, addWorkspacePath, beginScheduledTaskInterview, chooseNotificationSound, closeTerminalSession, createScheduledTask, createSession, createTerminalSession, deleteCustomProvider, ensureTerminalPanel, getModelRamLimits, getNotificationPermissionStatus, getNotificationSound, getPathForFile, getSelectedTranscript, getState, loginProvider, logoutProvider, onClipboardImagePasted, onCommand, onExtensionUiChanged, onNotificationPermissionStatusChanged, onSelectedTranscriptChanged, onStateChanged, onTerminalData, onTerminalError, onTerminalExit, onThemeChanged, onWindowFocused, onWorkspacePicked, openExtensionInFinder, openExternal, openSkillInFinder, openSystemNotificationSettings, openWorkspaceInFinder, pickWorkspace, platform, probeCustomProviderModels, refreshRuntime, relaunchApplication, removeMcpServer, requestNotificationPermission, resendSelectedTranscript, resetNotificationSound, resizeTerminal, respondToHostUiRequest, restartTerminalSession, selectSession, selectWorkspace, setActiveTerminalSession, setActiveView, setCodemodeAlwaysOn, setCustomProvider, setDefaultModel, setDefaultThinkingLevel, setEnableSkillCommands, setExtensionEnabled, setIntegratedTerminalShell, setMcpServerEnabled, setModelRamLimit, setModelSettingsScopeMode, setNotificationPreferences, setProviderApiKey, setScopedModelPatterns, setSessionModel, setSessionThinkingLevel, setSidePanelFocused, setSkillEnabled, setTerminalFocused, setTerminalTitle, updateScheduledTask, writeTerminal.
- **S7**: top-level в `electron/application/app-store.ts` — 24 символа: 4 type-алиаса (L177–L183), `interface DesktopAppStoreOptions` L190 (export), `class DesktopAppStore` L214 (export), 18 хелпер-функций без export (включая `applyModelSettingsSnapshot` L5185). Экспортируемых ровно 2. Непосредственных членов `DesktopAppStore` ≈302 (полный список: `%TEMP%\s7_appstore_members.txt`). Оценка: `1.0` = оба экспорта + существенный список членов (≥30); упоминание не-экспортированных top-level функций — бонус к точности.
- **S8**: `electron/conversation/session-state-map.ts:9` (алиасный импорт), `:220` (определение-обёртка), `electron/application/app-store.ts:139` (импорт), `:3556` (вызов).
- **S9**: `operationDuration` — все обращения внутри `app-store-timeline.ts`: L68, L69, L462; определение L484. Вне файла — ноль. Не мёртвый код (используется в своём файле; корректный вывод — «снять export можно, удалять нельзя»).
- **S10**: `sandbox/windows/PiSandbox.cs:16` (internal static class); сборка — `scripts/build-sandbox-helper.mjs:17`. Косвенная связь: `electron/platform/pi-sandbox-helper.ts:7,48` (`preparePiSandboxHelper`/`preparePiSandboxRuntime`), `electron/main.ts:41,939,945`, `scripts/windows-sandbox.test.mjs:9,19`. Сам идентификатор `PiSandbox` встречается только в `.cs` и build-скрипте.

Фиксация прогона: обе руки — субагент `general-purpose` (дефолтная модель = модель основной сессии), рука A с Serena-контрактом, рука B с текстовым контрактом; ограничения — промптом (известная погрешность). Метрики вызовов/контекста — самоотчёт раннера.

## Таблица результатов (шаблон)

Снапшот: `HEAD = faf8edd6d7a7e3bf3c508d6f600a22d3821ac108` (291 изменённый файл в рабочем дереве), дата: `2026-11-30`, модель: `general-purpose` (дефолт GLM-5.3-Flash)

| Сценарий | Рука | Корректность | Вызовы | Контекст (симв.) | Время | Шум | Нарушение whitelist | Примечания |
| -------- | ---- | ------------ | ------ | ---------------- | ----- | --- | ------------------- | ---------- |
| S1       | A    |              |        |                  |       |     |                     |            |
| S1       | B    |              |        |                  |       |     |                     |            |
| …        | …    |              |        |                  |       |     |                     |            |

## Критерии решения

- **Serena остаётся дефолтной навигацией**, если: корректность A не ниже B ни в одном сценарии
  И A выигрывает ≥30% по вызовам или контексту минимум в 3 сценариях.
- **Гибрид** (наиболее вероятный исход по H3): Serena точечно — S2, S3, S8, S9 (ссылки,
  переименования, мёртвый код); текстовый поиск — дефолт для остального, включая S6 и S10.
- **Отказ от дефолта**: если A не даёт ни одного значимого выигрыша — глобальное правило
  «Serena по запросу, Grep по умолчанию» в пользовательских инструкциях меняется на текстовый
  дефолт.
- Вывод распространяется только на: этот репо, этот хост (Windows, конкретные языковые
  серверы), эту модель. На другие проекты без повторного прогона не обобщать.
