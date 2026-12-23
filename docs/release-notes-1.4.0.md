# pi-gui 1.4.0

[English](#english) · [Русский](#русский)

## English

pi-gui 1.4.0 is a workflow, reliability and conversation release. It makes agent work
easier to control while a run is active, gives text-only models a practical way to inspect
images, makes answered questions and failures visible as durable chat records, and adds
controls for subagents, skills and MCP tools. The desktop also gets richer chat rendering,
a cleaner composer and a round of startup and runtime performance work.

### Composer and running turns

- **Send while the agent is working without a queue panel.** Pressing <kbd>Enter</kbd> or
  clicking Send during an active run now sends the message immediately as a steer, just
  like the former Steer action. The "Queued · follow-up" panel with Edit/Delete/Steer has
  been removed; background follow-ups still appear in the transcript when they start.
- **Optional contextual next-step suggestions.** After a completed or failed turn with an
  assistant reply, the selected model can suggest a short next message in the composer.
  Suggestions are bounded: the latest turn is summarized (up to 1600 characters, no raw
  tool output, secrets redacted), the request uses no tools, waits 600 ms and is cancelled
  by typing, sending a message or starting a new run. The model is asked for two short
  sentences — the next action and how to verify it — with a 400-character cap. Reasoning
  models get one retry when truncated; generic replies such as "Ок" are rejected.
  Suggestions are ephemeral (Tab accepts, Escape dismisses), report usage in the app log,
  and can be turned off in **Settings → General → Composer suggestions**.
- **Answered questions leave a readable record.** An answered `ask_user` question no
  longer looks like it vanished. The interactive card is replaced by a compact
  **"Выбрано: <answer>"** record in the transcript, and that record survives reopening
  the thread. Only one unanswered question card is active at a time. While a question is
  waiting, every tool is paused until the user replies.
- **Compact error cards.** Transcript, tool and assistant errors use one compact title
  with an icon instead of a large box or expandable details. The card has no background
  or border; text is muted with a subtle red tint, and red is reserved for the icon.
- **Cleaner composer controls.** The composer follows a Codex-style layout with model and
  reasoning effort in one selector, including a draggable effort slider. Obsolete footer
  controls were removed.

### Chat rendering

- Rich chat blocks now cover Mermaid diagrams (sized to the message width and readable in
  both themes), syntax-highlighted diffs, inline workspace images, audio/video players,
  sandboxed HTML/SVG previews, charts and searchable/sortable tables from referenced
  CSV/TSV/JSON files. Rendering work is trimmed during streaming.
- The Browser panel opens automatically when the agent starts using a browser tool.
- Duplicate or empty reference blocks below assistant replies were removed.

### Images for text-only models and context handling

- **Automatic local vision help.** Text-only models can now inspect attached images and
  images returned by `read` through the local Windows OCR/VLM helper. The original image
  stays in native Pi history; the model receives a bounded description.
- **Focused image follow-up.** The deferred `analyze_image` tool is enabled automatically
  for text-only models when an image is present. It asks one concentrated question,
  re-reads relevant OCR lines from upscaled crops and asks the local VLM about a cropped
  region. This restores spaces/underscores in model IDs and error codes and answers color
  questions without sending the whole screenshot again. The focused result takes priority
  over the initial full-image description; the helper does not show the model anything
  outside the saved image, and OCR can still misread small text.
- **Capability and context sync.** If a local model loses image support, the cached
  `image` capability is removed immediately so requests do not fail with a stale vision
  payload. When switching to a model with a smaller context window, the driver compacts
  oversized context before sending the prompt instead of failing the turn.

### Agent verification, recovery and tools

- Normal tasks no longer require `task_checklist`; it remains optional and is used for
  `/goal` or explicit requests. Verification evidence is matched to the last edit,
  standalone checks are preferred, Russian word forms are understood, and PowerShell
  exits/build-script failures are classified correctly.
- Failed checks can be reused instead of rerun blindly; new failures are summarized after
  edits; batch-edit errors point at the failed fragment; shell failures get targeted repair
  lessons; no-match searches are normalized; safe verification epilogues and probe-script
  evidence are accepted. Prompt guidance and tool schemas are more compact, with bounded
  old shell history.
- `ask_user` pauses every tool until the user answers, including automatic `/goal`
  continuation. Path review is scoped to the requested paths, and scheduled-task state is
  persisted before the in-memory update so a restart cannot lose it.
- Session history indexing runs off the main thread and reconciles renames, keeping the
  UI responsive in long threads. LM Studio streams now have an idle timeout, and the local
  RAM guard validates a recovery window before unloading a running model.

### Subagents, skills and MCP

- **Settings → Subagents** chooses the model (inherit, Pi default or a specific model),
  reasoning effort and parallel limit (1–8) for the read-only research delegate and
  agent-spawned child threads. Unavailable models fall back safely and excess spawns get
  a clear error.
- **Skills into sets.** Skills can be grouped into sets with per-set or per-skill access:
  catalog in the system prompt, on-demand through `tool_search`, or command-only.
  Settings shows the estimated prompt-token cost and includes access-mode controls.
- **MCP tool controls.** Each MCP server or individual tool (including wildcard patterns)
  can use code mode, deferred discovery through `tool_search`, direct declaration or be
  hidden. Settings → MCP servers shows the estimated prompt cost.
- **Game-development workflows.** New Unity and web/Three.js agent stacks and project
  templates, free-asset catalogs, intake/asset-budget/QA gates and style-continuity
  guidance are available as skills and bootstrap templates.

### Performance and stability

- Fewer full-state copies on window publishes, virtualized thread search, deferred
  terminal and syntax startup, and lower streaming/render churn keep the desktop responsive
  in larger workspaces.
- Scheduled-task persistence, session rename reconciliation and the LM Studio idle timeout
  close several restart and stalled-stream failure modes.

### Compatibility and limits

- Native Pi session history remains the source of truth; no competing history store or
  migration was added. Existing sessions, settings and stored goals remain compatible.
- Answered question records add a `selected` field to the existing `pi-gui.card` entry;
  they are read from the session file and shown in place. Older sessions without the field
  behave as before.
- Contextual composer suggestions make one extra bounded model call after eligible turns;
  disable them in Settings → General if the extra request is not wanted.
- The local vision helper runs on the CPU and can take several seconds on a dense
  screenshot; OCR results are evidence with possible recognition errors, not an exact
  transcription guarantee.
- Pi SDK 1.4.0; Node 24 for CLI and Electron 37.10.3 / Node 22 for host checks on Windows.

### Testing

- Driver and unit tests cover task checklist evidence, verification retries, shell error
  classification, `ask_user` pause and answer persistence, card parsing/filtering,
  contextual composer suggestions, image capability sync, focused image crops and local
  vision behavior, subagent limits, skill-set/MCP exposure, rich rendering and cancellation.
- Electron core specs cover composer suggestions, immediate steering without a queue
  panel, question cards with "Выбрано:" persistence after reopen, extension card actions,
  `ask_user` pause, effort/model controls, rich chat blocks, browser auto-open, subagent
  settings and MCP/skill controls.
- The release validation table below records the commands run for this release.

## Русский

pi-gui 1.4.0 — релиз про управляемость работы агента, надёжность и общение в чате. Во
время выполнения сообщение теперь сразу отправляется как Steer, текстовые модели
получают практичный способ разбирать изображения, отвеченные вопросы и ошибки остаются
в чате понятными записями, а для субагентов, навыков и MCP-инструментов появляются
отдельные настройки. Десктоп также получил богатые блоки в чате, более аккуратный
композер и оптимизацию запуска и работы интерфейса.

### Композер и работа во время выполнения

- **Отправка без панели очереди.** <kbd>Enter</kbd> или кнопка отправки во время
  активного выполнения сразу отправляют сообщение как Steer — так же, как раньше
  работала кнопка Steer. Панель «Queued · follow-up» с Edit/Delete/Steer удалена; фоновые
  follow-up по-прежнему появляются в переписке, когда действительно начинают выполняться.
- **Необязательные контекстные подсказки следующего шага.** После завершённого или
  неуспешного хода с ответом модели выбранная модель может предложить короткую
  следующую реплику прямо в композере. В запрос попадает только сводка последнего хода
  (до 1600 символов, без сырого вывода инструментов, секреты скрыты), инструменты не
  используются, генерация ждёт 600 мс и отменяется при вводе текста, отправке сообщения
  или новом запуске. Модель просят написать два коротких предложения — действие и его
  проверку — с лимитом 400 символов. Для reasoning-моделей при обрезке делается одна
  повторная попытка; ответы вроде «Ок» отклоняются. Подсказка временная (Tab принимает,
  Escape скрывает), расход токенов пишется в лог, а саму возможность можно выключить в
  **Settings → General → Composer suggestions**.
- **Отвеченный вопрос остаётся понятной записью.** После ответа на `ask_user`
  интерактивная карточка исчезает, но вместо неё в переписке остаётся компактная строка
  **«Выбрано: <ответ>»**, которая сохраняется и после повторного открытия чата. Активной
  одновременно может быть только одна неотвеченная карточка вопроса. Пока вопрос ждёт
  ответа, все инструменты приостановлены.
- **Компактные карточки ошибок.** Ошибки в переписке, инструментах и ответах ассистента
  показываются одной короткой строкой с иконкой, без большой рамки и без раскрытия
  подробностей. Фона и рамки нет; текст приглушённый с лёгким красным оттенком, красный
  остаётся только у иконки.
- **Более чистый композер.** Композер оформлен в стиле Codex: модель и уровень
  рассуждений объединены в одном селекторе, а уровень усилий (effort) можно плавно
  перетаскивать ползунком. Устаревшие элементы футера убраны.

### Отображение чата

- В чате поддерживаются Mermaid-диаграммы (масштабируются по ширине сообщения и читаемы
  в обеих темах), diff с подсветкой синтаксиса, изображения из рабочей папки,
  аудио/видео-плееры, изолированные HTML/SVG-превью, графики и искомые/сортируемые
  таблицы из CSV/TSV/JSON, на которые ссылается ответ. Нагрузка на отрисовку во время
  стриминга снижена.
- Панель Browser автоматически открывается, когда агент начинает пользоваться
  браузерным инструментом.
- Дублирующие или пустые блоки ссылок под ответами ассистента убраны.

### Изображения для текстовых моделей и контекст

- **Автоматическая локальная помощь со зрением.** Текстовые модели теперь могут
  разбирать прикреплённые изображения и изображения, которые вернул `read`, через
  локальный Windows OCR/VLM helper. Оригинал остаётся в нативной истории Pi, а модель
  получает ограниченное по объёму описание.
- **Точечный follow-up по изображению.** Отложенный инструмент `analyze_image`
  автоматически становится доступен текстовой модели, когда в запросе есть изображение.
  Он задаёт один сфокусированный вопрос, повторно читает нужные строки OCR на
  увеличенных кропах и спрашивает локальную VLM о вырезанном фрагменте. Это помогает
  восстановить пробелы/подчёркивания в ID модели и кодах ошибок и узнать цвет элемента,
  не отправляя весь скриншот заново. Результат focused-анализа приоритетнее первого
  общего описания; helper не показывает модели ничего за пределами сохранённого
  изображения, но OCR всё ещё может ошибаться на мелком тексте.
- **Синхронизация возможностей и контекста.** Если локальная модель перестала
  поддерживать изображения, кэшированная возможность `image` сразу снимается, чтобы
  запросы не падали из-за устаревшего vision-блока. При переходе на модель с меньшим
  контекстным окном драйвер сжимает слишком большой контекст до отправки запроса, а не
  роняет ход.

### Проверка, восстановление и инструменты агента

- Для обычных задач `task_checklist` больше не обязателен: он остаётся необязательным и
  используется для `/goal` или явных запросов. Доказательства проверок привязываются к
  последней правке, предпочтение отдаётся отдельным командам, учитываются русские
  словоформы, а коды выхода PowerShell и ошибки build-скриптов классифицируются верно.
- Неудачные проверки переиспользуются вместо слепого повторного запуска; новые ошибки
  суммируются после правок; ошибки batch-edit указывают на проблемный фрагмент; ошибки
  оболочки получают точечные уроки исправления; поиск без совпадений нормализуется;
  безопасные verification-эпилоги и evidence из probe-скриптов принимаются. Подсказки и
  схемы инструментов стали компактнее, старая история shell ограничена.
- `ask_user` приостанавливает все инструменты до ответа пользователя, включая
  автоматическое продолжение `/goal`. Проверка путей ограничена запрошенными путями, а
  состояние запланированных задач сохраняется до обновления памяти, чтобы перезапуск не
  терял изменения.
- Индексация истории сессий вынесена с главного потока и учитывает переименования —
  интерфейс остаётся отзывчивым в длинных чатах. У потоков LM Studio появился idle-
  timeout, а локальный RAM-guard проверяет окно восстановления до выгрузки работающей
  модели.

### Субагенты, навыки и MCP

- **Settings → Subagents** позволяет выбрать модель (наследовать, по умолчанию Pi или
  конкретную), уровень рассуждений и лимит параллельности (1–8) для read-only
  исследования и дочерних чатов агента. Недоступные модели безопасно откатываются к
  родительской/модели по умолчанию, а лишние запуски получают понятную ошибку.
- **Навыки в наборы.** Навыки можно объединять в наборы и задавать доступ на уровне
  набора или отдельного навыка: каталог в системном промпте, загрузка по требованию
  через `tool_search` или только как slash-команда. Settings показывает оценку
  стоимости в токенах промпта и содержит переключатели режимов.
- **Управление MCP-инструментами.** Для каждого MCP-сервера или отдельного инструмента
  (включая шаблоны с `*`) можно выбрать code mode, отложенное обнаружение через
  `tool_search`, прямое объявление или скрытие. Settings → MCP servers показывает
  оценку стоимости в промпте.
- **Игровые workflow.** Добавлены стеки и шаблоны проектов для Unity и веб-игр на
  Three.js, каталоги свободных ассетов, правила бюджета ассетов, intake/QA-гейты и
  рекомендации по сохранению стиля — в виде навыков и bootstrap-шаблонов.

### Производительность и стабильность

- Меньше полных копий состояния при публикациях окна, виртуализированный поиск по
  диалогам, отложенный запуск терминала и подсветки синтаксиса и сниженная нагрузка на
  стриминг/отрисовку делают десктоп отзывчивее в больших проектах.
- Сохранение запланированных задач, согласование переименований сессий и idle-timeout
  LM Studio закрывают несколько сценариев потери состояния после перезапуска и
  зависших потоков.

### Совместимость и ограничения

- Нативная история сессий Pi остаётся источником истины; конкурирующее хранилище истории
  или миграция не добавлялись. Существующие сессии, настройки и сохранённые цели
  совместимы.
- Записи отвеченных вопросов добавляют поле `selected` в существующую запись
  `pi-gui.card`; они читаются из файла сессии и показываются на прежнем месте. Старые
  сессии без этого поля работают как раньше.
- Контекстные подсказки композера делают один дополнительный ограниченный вызов модели
  после подходящих ходов; их можно выключить в Settings → General.
- Локальный vision helper работает на CPU и на плотном скриншоте может занимать
  несколько секунд; OCR — это свидетельство с возможными ошибками распознавания, а не
  гарантия идеальной транскрипции.
- Pi SDK 1.4.0; Node 24 для CLI и Electron 37.10.3 / Node 22 для проверок на Windows.

### Тестирование

- Тесты драйвера и unit-тесты покрывают доказательства task_checklist, повторы проверок,
  классификацию ошибок shell, паузу `ask_user` и сохранение ответа, разбор/фильтрацию
  карточек, контекстные подсказки композера, синхронизацию vision-возможностей,
  точечные кропы и локальный vision helper, лимиты субагентов, режимы доступа
  навыков/MCP, rich-рендеринг и отмену.
- Electron core-спеки покрывают подсказки композера, немедленный Steer без панели
  очереди, карточки вопросов с сохранением «Выбрано:» после переоткрытия, действия
  extension-карточек, паузу `ask_user`, выбор модели/effort, rich-блоки чата,
  автооткрытие Browser, настройки субагентов и управление MCP/навыками.
- Таблица проверки релиза ниже фиксирует команды, выполненные для этого релиза.

## Release validation / Проверка релиза

Windows x64.

| Check / Проверка                                          | Result / Результат                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release version contract / config (`1.4.0`, tag `v1.4.0`) | Pass (`verify-release-version --tag v1.4.0`, `verify-release-config`)                                                                                                                                                                                                                                                                                                     |
| Format / lint / architecture / typecheck                  | Pass (`pnpm check`: `format:check`, `lint`, `check:architecture`, `typecheck`)                                                                                                                                                                                                                                                                                            |
| Full baseline (`pnpm check`)                              | Pass: guards, catalogs, driver 904 passed / 0 failed / 2 skipped, extension-ui 9 passed, extension examples, release helpers 32 passed, game pipeline 55 passed, desktop unit 613 passed / 3 skipped. Desktop unit ran with `PI_APP_TEST_WORKERS=4` because the single-worker run exceeded the 300-second local command cap.                                              |
| Targeted Electron core checks                             | Pass (`PI_APP_TEST_DISPLAY=secondary`): 13 passed / 1 skipped in 2.4 min across composer-suggestions, queued-messages, ask-user-card, extension-card-actions, t19-ask-user-pause and vision-helper. The skipped `vision-helper` live test is opt-in via `PI_APP_VISION_HELPER_LIVE=1`. Full unsharded `pnpm e2e` was not rerun; only the changed surfaces above were run. |
| Packaged Windows smoke / terminal                         | Pass: `packaged-smoke` 1/1 and `packaged-terminal` 1/1 in 26.5 s on the unpacked 1.4.0 build. Local package used `--config.win.signAndEditExecutable=false` because this host cannot create symlinks in the electron-builder `winCodeSign` cache; the default-config package attempt failed at that extraction step. The release workflow builds the default config.      |
| Git / release publication                                 | Changes validated before the local release commit; tag, push and GitHub Release were not performed in this task.                                                                                                                                                                                                                                                          |
