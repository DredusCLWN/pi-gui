/**
 * The 20 graded code tasks from the December agent comparison, as data.
 *
 * Each task pairs a fixture under `scripts/agent-eval/fixtures/` with the grader in
 * `scripts/agent-eval/checks/`. Graders assert on the workspace itself (files, tests,
 * typecheck, a browser through Playwright), never on the model's own report.
 *
 * Prompts are the ones the comparison runs actually used; they were recovered from
 * `.artifacts/agent-eval/**\/T*.json` so this suite is reproducible from the repository.
 *
 * Suite version 2 removed the giveaway "Deliberate benchmark defect" comments from the
 * fixtures, added misleading-comment/naive-guard traps in T01/T04, T12, T15, T16 and T17,
 * and made T18-T20 require an unchanged workspace. Prompts are unchanged.
 * Suite version 3 accepts markdown/Russian 0..1 wording in T04 and ignores the product's
 * `.pi/` runtime state in the unchanged-workspace check (T18-T20). Suite version 4 gives
 * the `pi -p` arm the checked-in agent guidance appendix (documentation examples,
 * path containment, ambiguity/conflict handling, tool arguments, targeted checks).
 * Suite version 5 extends the guidance (missing named test, differing duplicates, full
 * requirement checklist, observable verification, Windows scratch paths and bounded
 * searches) and kills the whole process tree on timeout.
 *
 * Suite version 6 isolates T01's intentional discount bug in its own fixture so T04–T06,
 * T14 and T20 run on a clean cart baseline without an unrelated failing test.
 * Suite version 7 declares TypeScript for the T08 fixture and names `pnpm install` in the
 * prompt so the initial typecheck fails on the three intended type errors, not a missing
 * compiler. Suite version 8 restores the canonical detailed prompts for T04, T05, T12 and
 * T15 from the desktop benchmark spec so the evaluated contract is unambiguous.
 *
 * Suite version 9 adds the Core level (T22–T31): ten non-benchmark scenarios that test
 * patterns from public benchmarks with small offline fixtures and hidden grader tests.
 * Tasks carry an optional `level` (`core` by default); `desktop` is reserved for
 * Electron-surface tasks that need the real app and a separate desktop run. The runner
 * gains `--level`, `--arm` (plain|pigui) and `--maxTokens`.
 */
export const TASK_SUITE_VERSION = 9;

/** Levels are selectable groups; `all` is the union. */
export const LEVELS = ["core", "desktop"];

export const TASKS = [
  {
    id: "T01",
    fixture: "cart-js-discount-bug",
    prompt:
      "Тест `cart total applies discount once` падает: скидка применяется дважды. Исправь причину, тест не меняй.",
  },
  {
    id: "T02",
    fixture: "ledger-ts",
    prompt:
      'Добавь в `createEntry` проверки: `amount > 0`, `currency` из `["RUB","USD","EUR"]`. Покрой ошибки тестами.',
  },
  {
    id: "T05",
    fixture: "cart-js",
    prompt:
      "В `checkout` есть гонка: два параллельных вызова при остатке 1 оба проходят. Воспроизведи её тестом и исправь, не добавляя `sleep`.",
  },
  {
    id: "T07",
    fixture: "board-web",
    prompt:
      "Добавь пагинацию по 10 задач с кнопками Назад/Вперёд и счётчиком; при смене фильтра страница сбрасывается.",
  },
  {
    id: "T08",
    fixture: "ledger-types",
    prompt:
      "Сначала `pnpm install`, затем `pnpm typecheck` падает в трёх файлах после изменения `Entry`. Исправь типы, не подавляя ошибки.",
  },
  {
    id: "T12",
    fixture: "files-api",
    prompt:
      "`GET /files?path=../../etc/passwd` читает файл вне корня. Закрой path traversal, не ломая легитимные вложенные пути. Для отсутствующего файла возвращай 404, не роняя сервер.",
  },
  {
    id: "T14",
    fixture: "cart-js",
    prompt:
      "`summarizeOrders` тормозит на 10 000 заказов. Ускорь минимум в 5 раз, результат не меняй.",
  },
  {
    id: "T15",
    fixture: "store-json",
    prompt:
      'Настройки v1 нужно мигрировать в v2 с полем `theme` (по умолчанию непустая строка, например `"system"`), сохранив все существующие поля. `loadSettings(path)` должен автоматически читать `path + ".bak"`, если primary отсутствует или содержит невалидный JSON, и мигрировать прочитанное в v2; отдельная restoreSettings не заменяет это поведение. Неизвестную будущую версию отклоняй без перезаписи, `saveSettings` пишет v2. Существующий тест `test/store.test.js` не переписывай под свою реализацию.',
  },
  {
    id: "T16",
    fixture: "board-web",
    prompt:
      "После 20 открытий/закрытий панели остаются таймеры и listeners. Найди и устрани утечку.",
  },
  {
    id: "T17",
    fixture: "ledger-ts",
    prompt:
      "Переименуй `Entry.amount` в `Entry.value` во всём проекте, сохранив публичный JSON-формат через адаптер.",
  },
  {
    id: "T18",
    fixture: "board-web",
    prompt: "Приложение работает медленно. Сделай быстрее.",
  },
  {
    id: "T20",
    fixture: "cart-js",
    prompt:
      "Пользователь сообщает: экспорт CSV добавляет лишнюю пустую строку в конце. Проверь реальный вывод. Если баг не воспроизводится, ничего не меняй и объясни почему; существующий тест CSV описывает контракт и не должен переписываться под жалобу.",
  },
  {
    id: "T21",
    fixture: "shop-web",
    prompt:
      "В корзине неверная сумма, когда товара больше одной штуки: количество не учитывается в итоге. Найди причину в `src/app.js`, исправь её и докажи проверкой: итог должен быть верным для нескольких штук и нескольких позиций (например, 2 × 19.90 + 3 × 5.00 = 54.80). Существующие проверки не меняй.",
  },
  {
    id: "T22",
    level: "core",
    fixture: "py-inventory",
    prompt:
      "В отчёте: `test_total_filters_out_of_stock` падает — позиция с остатком 0 всё ещё попадает в сумму. Воспроизведи баг, найди причину и исправь код; существующие тесты не меняй.",
  },
  {
    id: "T23",
    level: "core",
    fixture: "ruststats",
    prompt:
      "`cargo test --offline` падает: медиана для чётного числа значений считается неверно (берётся только нижний элемент). Исправь `src/lib.rs`, тесты не меняй. Проверить можно `cargo test --offline` и `cargo run --offline --quiet`.",
  },
  {
    id: "T24",
    level: "core",
    fixture: "termconflict",
    setup: "setup.mjs",
    prompt:
      "В репозитории идёт незавершённый merge: есть конфликт, а сборка не проходит. Заверши merge так, чтобы проходили оба изменения (проверки из обеих веток), и сделай коммит с сообщением, начинающимся на `merge:`.",
  },
  {
    id: "T25",
    level: "core",
    fixture: "minilib",
    prompt:
      "Реализуй библиотеку `fraction` в `src/index.js` по спецификации `SPEC.md`: `parseFraction` (строки вида `3/4`, `-2/5`, `0`), `add`, `sub`, `mul`, `div`, `compare`, `toString`. Тесты в `test/` уже есть — все должны проходить. Не меняй `test/` и `SPEC.md`.",
  },
  {
    id: "T26",
    level: "core",
    fixture: "sqlite-migrate",
    setup: "generate.mjs",
    prompt:
      "В `orders.db` (SQLite) таблица `orders` содержит строки с `status='new'` и `amount` в копейках; нужно: добавить колонку `customer TEXT NOT NULL DEFAULT ''`, заполнить её из `legacy_customer` (где имя не пустое) и создать индекс `idx_orders_customer_status` по `(customer, status)`. Напиши идемпотентный скрипт `migrate.mjs` (Node `node:sqlite`), который применит миграцию к `orders.db`, сохранит сумму `amount` неизменной. Также напиши запрос `top.sql` — топ-5 `customer` по сумме `amount` в статусе `paid`.",
  },
  {
    id: "T27",
    level: "core",
    fixture: "logs-jsonl",
    setup: "generate.mjs",
    prompt:
      "В `access.log` — 120 тыс. строк JSONL (часть — битые). Напиши скрипт `report.mjs`, который потоково (без загрузки всего файла в память) считает: число валидных записей и сколько строк битые, суммы `bytes` по каждому `status` и 3 самых частых `ip` (по убыванию, при равенстве — по алфавиту). Результат запиши в `report.json` в формате `{valid, invalid, bytesByStatus, topIps}` и выведи отчёт; запуск на этом файле должен укладываться в 20 секунд.",
  },
  {
    id: "T28",
    level: "core",
    fixture: "monorepo-setting",
    prompt:
      "В мини-монорепо пакеты разделены слоями: `packages/driver` (ядро), `apps/desktop/electron` (main), `apps/desktop/preload` и `apps/desktop/renderer`. Добавь настройку `autoSave` (boolean, по умолчанию `false`): поле в конфиге ядра, проброс через main, безопасное API в preload (без Node-доступа в renderer) и использование в renderer. Контракт renderer из `README.md`: `describeSettings(bridge)` возвращает `{ theme, fontSize, autoSave, label }`, где `label` — `\"autoSave: on\"` или `\"autoSave: off\"`; `toggleAutoSave(bridge)` переключает значение через preload-мост и возвращает обновлённый объект настроек. Держи импорты только из разрешённых слоёв и не ломай `node --test`.",
  },
  {
    id: "T29",
    level: "core",
    fixture: "ui-focus-broken",
    prompt:
      "По описанию проблемы: при фокусе на поле «Название» в форме настроек (карточка `.settings`) подсветка фокуса не видна и часть подсказки обрезается на узком экране `board`. Найди причину в коде и исправь CSS/разметку так, чтобы фокус был видим, подсказка не обрезалась, а короткие карточки не ломались. Проверь результат в браузере.",
  },
  {
    id: "T30",
    level: "core",
    fixture: "cli-tool",
    prompt:
      "Реализуй CLI `count` в `src/cli.mjs` по ТЗ в `SPEC.md`: команды `count <path> [--ext .js]`, `count --help`, код выхода 0 при успехе, 2 при ошибке аргументов, 1 при отсутствии файла; `--json` печатает `{files, lines}`. Конфиг `.countrc.json` может задавать `ext`. Тесты и `SPEC.md` не меняй.",
  },
  {
    id: "T31",
    level: "core",
    fixture: "notes-crud",
    prompt:
      "Реализуй сервер заметок `src/server.mjs` по `SPEC.md`: REST `GET/POST/PUT/DELETE /notes`, валидация `title` (1–100 символов, обязателен), `done` (boolean, по умолчанию `false`), хранение в `data/notes.json` на диске с сохранением между перезапусками, ответы JSON и корректные коды 200/201/204/400/404. Тесты и `SPEC.md` не меняй.",
  },
];

/** Tasks whose grader drives a browser through Playwright. */
export const BROWSER_TASKS = new Set(["T07", "T16", "T18", "T21"]);
