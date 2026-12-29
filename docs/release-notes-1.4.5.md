# pi-gui 1.4.5

[English](#english) · [Русский](#русский)

## English

pi-gui 1.4.5 is an economy and polish release for the chat experience: the agent spends
fewer tokens on shell output and tool schemas, keeps its prompt cache warm longer, the
usage card shows why the cache is warming or stopped and what the last reply cost, and
service notes like the completion gate are now one quiet line instead of a raw label with
service text. Questions also behave better: batched `ask_user` calls no longer vanish, and
long answer options wrap and scroll.

### Token economy

- **Shell output is capped at 3000 characters instead of 12000.** Head and tail are kept,
  the full output still goes to the saved temp file, and `transcript_output` finds it by
  id, offset or search; the middle is one line with the omitted size. In a sample of 8
  sessions this removes roughly 14.1M characters (about 3.5M tokens) of transcript growth.
- **Goal tools stay declared until the run ends.** Finishing a goal mid-run no longer
  drops `goal_status` and `task_checklist` from the next request, so the cached prompt
  prefix is not rewritten while the model keeps calling tools; the schemas are removed at
  the end of the run.
- **Shorter tool schemas.** `ask_user`, `project_pointers` and `build_state` descriptions
  were tightened without changing their contract (active tool surface 6261 → 5992 chars;
  the `prompt-surface` fixture was regenerated).
- **The context card shows the price of the last reply** (`lastTurnCost`) next to the
  session total, so a run's cost is visible per call, not only as a whole-session number.
- **Prompt cache status is visible.** When pi's cache warmer is refreshing or stopped, the
  context card says so and why (for example "warming off: cache warming disabled"); the
  pre-first-request wait state is not shown.

### Questions in chat

- **Batched `ask_user` calls are no longer lost.** When a model sends several questions in
  one turn, only the first is shown; the rest used to come back as generic failures and
  the model waited for answers to questions the user never saw. They are now marked as
  "not shown", and after the user answers, a hidden note asks the model to ask the
  remaining ones one at a time.
- **Long options wrap and the list scrolls.** A long answer option is no longer clipped by
  the single-line file-row layout, and many options stay reachable: the option list is
  capped at `min(280px, 42vh)` with vertical scrolling while the answer form stays visible.

### Service notes in chat

- **Gates and guard notes become quiet status lines.** `pi-gui.completion-gate`,
  `pi-gui.review-gate`, `pi-gui.verification-ledger` and `pi-gui.run-stopped` no longer
  print a raw `customType` label plus the English service text. Each renders as one muted
  line like the working markers: "Checking requirements" / "Reviewing changes" with a soft
  shimmer, "Failed check needs attention" / "Stopped at a task checkpoint" in the warning
  tone. The raw service text stays on the row tooltip. Goal cards (`goal-continuation`,
  `goal-time-up`) are unchanged.

### Benchmark

- **`test:perf:parallel-children` passes.** Its fixture lifts Settings → Subagents
  `maxParallel` to the child count (capped at the product limit of 8; the default stays
  1. and calls the local runner directly instead of a nested `pnpm`.

### Before release

- `pnpm check` passed (format, lint with `--max-warnings 0`, architecture guards,
  typecheck, baseline: 603 passed, 3 skipped).
- `pnpm test:release-helpers` (32 passed), `pnpm verify:release-config` and
  `pnpm verify:release-version` (valid for 1.4.5).
- `pnpm --filter @pi-gui/pi-sdk-driver test`: 941 tests, 939 passed, 2 skipped.
- Electron core specs on the real app (second display): `completion-gate-message.spec.ts`
  (all four status lines), `ask-user-card.spec.ts` (long options wrap and scroll, picked
  answer records) and `composer-effort-usage.spec.ts` passed.
- Packaged build: `package:win:dir` builds and embeds version 1.4.5; `packaged-smoke` and
  `packaged-terminal` passed.
- Not repeated for this patch release: the full Electron core suite (the 30-minute run
  covered ~120 of 207 specs; failures seen there are known host issues such as
  `delete-chat.spec.ts`, `agent-regressions.spec.ts`, `extension-custom-messages.spec.ts`,
  `workspace-files.spec.ts`, `transcript-annotations.spec.ts`, none in this diff) and
  runs with a real provider.

## Русский

pi-gui 1.4.5 — релиз экономии и полировки чата: агент тратит меньше токенов на вывод
команд и схемы инструментов, дольше сохраняет кэш промпта, карточка контекста
показывает, греется ли кэш и почему он остановлен, и сколько стоил последний ответ, а
служебные заметки вроде completion-gate стали одной тихой строкой вместо сырого ярлыка
с техническим текстом. Вопросы тоже ведут себя лучше: пакетные вызовы `ask_user` больше
не теряются, а длинные варианты ответа переносятся и прокручиваются.

### Экономия токенов

- **Вывод команд обрезается на 3000 символах вместо 12000.** Начало и конец
  сохраняются, полный вывод по-прежнему пишется во временный файл, а `transcript_output`
  находит его по id, offset или поиску; середина заменена одной строкой с размером
  пропуска. В выборке из 8 сессий это убирает около 14,1 млн символов (примерно 3,5 млн
  токенов) прироста транскрипта.
- **Инструменты цели остаются объявленными до конца прогона.** Завершение цели посреди
  хода больше не убирает `goal_status` и `task_checklist` из следующего запроса — кэш
  префикса промпта не переписывается, пока модель ещё вызывает инструменты; схемы
  снимаются в конце прогона.
- **Более короткие схемы инструментов.** Описания `ask_user`, `project_pointers` и
  `build_state` сжаты без изменения контракта (активная поверхность инструментов
  6261 → 5992 символа; фикстура `prompt-surface` перегенерирована).
- **Карточка контекста показывает цену последнего ответа** (`lastTurnCost`) рядом с
  суммой за сессию — стоимость видна на каждый вызов, а не только за весь чат.
- **Статус кэша промпта виден.** Когда прогрев кэша в pi выполняется или остановлен,
  карточка контекста пишет, что именно и почему (например, «warming off: cache warming
  disabled»); состояние ожидания до первого запроса не показывается.

### Вопросы в чате

- **Пакетные вызовы `ask_user` больше не теряются.** Если модель задаёт несколько
  вопросов за один ход, показывается только первый; остальные раньше возвращались как
  обычные ошибки, и модель ждала ответа на вопросы, которых пользователь не видел.
  Теперь они помечаются как «не показаны», а после ответа пользователя скрытая заметка
  просит модель задать оставшиеся вопросы по одному.
- **Длинные варианты переносятся, список прокручивается.** Длинный вариант ответа
  больше не обрезается однострочной вёрсткой строки файла, а при большом числе вариантов
  список остаётся доступным: высота ограничена `min(280px, 42vh)` с вертикальной
  прокруткой, форма ответа остаётся на экране.

### Служебные заметки в чате

- **Гейты и заметки-сторожа становятся тихими строками-статусами.**
  `pi-gui.completion-gate`, `pi-gui.review-gate`, `pi-gui.verification-ledger` и
  `pi-gui.run-stopped` больше не печатают сырой `customType` и английский служебный
  текст. Каждый показывается одной приглушённой строкой, как рабочие маркеры:
  «Проверяю требования» / «Просматриваю изменения» с мягким переливом, «Проверка не
  прошла» / «Остановлено на проверке» в предупреждающем тоне. Сырой текст остаётся в
  подсказке строки (тултипе). Карточки целей (`goal-continuation`, `goal-time-up`) не
  менялись.

### Бенчмарк

- **`test:perf:parallel-children` проходит.** Его фикстура поднимает `maxParallel` из
  «Settings → Subagents» до числа детей (не выше продуктового максимума 8; значение по
  умолчанию осталось 1) и вызывает локальный раннер напрямую вместо вложенного `pnpm`.

### Проверка

- `pnpm check` прошёл: форматирование, lint (`--max-warnings 0`), архитектурные guard'ы,
  typecheck и базовый набор (603 теста прошло, 3 пропущено).
- `pnpm test:release-helpers` (32 прошло), `pnpm verify:release-config` и
  `pnpm verify:release-version` (валидно для 1.4.5).
- `pnpm --filter @pi-gui/pi-sdk-driver test`: 941 тест, 939 прошло, 2 пропущено.
- Electron core-спеки на реальном приложении (второй дисплей):
  `completion-gate-message.spec.ts` (все четыре строки-статуса),
  `ask-user-card.spec.ts` (перенос и прокрутка длинных вариантов, запись выбранного
  ответа) и `composer-effort-usage.spec.ts` прошли.
- Упакованная сборка: `package:win:dir` собирается и содержит версию 1.4.5;
  `packaged-smoke` и `packaged-terminal` прошли.
- Для этого патч-релиза не повторялись: полный Electron core-suite (за 30 минут прогон
  дошёл до ~120 из 207 спеков; падения там — известные проблемы хоста, например
  `delete-chat.spec.ts`, `agent-regressions.spec.ts`, `extension-custom-messages.spec.ts`,
  `workspace-files.spec.ts`, `transcript-annotations.spec.ts`, ни одно не входит в diff
  1.4.5) и прогоны с реальным провайдером.
