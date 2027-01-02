# Modulator: что из принципов уже есть в PIGUI и что стоит встроить

Источник: репозиторий `PathGuided/modulator` (Apache-2.0) — event-driven runtime rules, completion gates, isolated review. Сверено с установленным `@earendil-works/pi-coding-agent` 1.4.0 и кодом в `packages/pi-sdk-driver/src` и `apps/desktop/electron`.

## Принципы Modulator (из README)

- Правила срабатывают по событию, а не промптом на старте: **Tell** (подсказать), **Change** (поправить вход инструмента / выгрузить лог), **Refuse** (заблокировать вызов или завершение), **Review** (свежая сессия проверяет работу на изолированной копии).
- Три слоя правил: универсальные, стековые, командные (`.modulator/pack.json`).
- Роли spec → build → review; «чат спит, пока не позвали»; польза меряется парными прогонами.
- Установка сейчас: npm-пакет `@pathguided/modulator` ставится из GitHub, нужен Pi ≥ 1.12 и Node ≥ 22.19; добавляет 4 скилла и свои сообщения в UI.

## Что уже есть в PIGUI

| Принцип                                         | Где в коде                                                                                                                                              | Оценка                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Правила по событию, 0 токенов на здоровых ходах | расширения в `packages/pi-sdk-driver/src/session-supervisor.ts` на `tool_call` / `tool_result` / `agent_before_settle`                                  | есть, тот же движок                    |
| Tell при промахе `edit`                         | `local-workflow-checkpoint.ts` — `currentEditContext` (выдержка ≤ 800 символов вокруг места правки); `edit-recovery-hint.ts` — «замена уже применена»   | есть                                   |
| Change: выгрузка больших выводов                | `local-shell-output-cap.ts` (обрезка до 3000 символов, полный текст в temp-файл), `saved-shell-output.ts`, `transcript-output.ts`                       | есть, строже порога 16 KiB у Modulator |
| Refuse вызов                                    | `local-workflow-checkpoint.ts` (блок повторов одного падения с бюджетом восстановления), `local-dead-end.ts`, блок правки UI без чтения `DESIGN.md`     | есть                                   |
| Refuse завершение без свежей проверки           | `task-readiness.ts` — на `agent_before_settle` возвращает `continue: true`; `evidenceFresh` / `EVIDENCE_STALE`                                          | есть, но мягче                         |
| Стековые правила «после правки TS — typecheck»  | `verification-ledger.ts`, `verification-command.ts`, `project_verify` умеет `typecheck`                                                                 | механизм есть, правила нет             |
| Командные правила репозитория                   | `.pi/project-notes.json`, `project-notes.ts`, `path-rules.ts`, вложенные `AGENTS.md`                                                                    | есть в другой форме                    |
| Spec: требования + тест на каждое               | скилл `writing-plans`, `task_checklist`, `agent_self_check` (plan → baseline → red → verify), `session-flags.ts` (`clarify-first`, `tdd-first`)         | дисциплина есть, ролей нет             |
| Парные A/B замеры                               | `agent_self_check`, `verification-ledger-*`, `session-usage-*`                                                                                          | есть                                   |
| Работа для любой модели                         | гейт `task-readiness` от модели не зависит; часть локальных костылей намеренно только для loopback (`isLoopbackModel` в `local-workflow-checkpoint.ts`) | соответствует AGENTS.md                |

## Чего нет

1. **Жёсткого стекового требования typecheck.** Финиш-гейт принимает любую свежую проверку: тест, сборку, typecheck или пробу. Прогон `node --test` без проверки типов его удовлетворит — ровно случай из примера Modulator `ts-typecheck-before-finish`.
2. **Изолированного ревью готовой работы.** Кирпичи есть: `createWorktree` / `forkThread` (`apps/desktop/electron/workspace/app-store-worktree.ts`), `create_child_thread`, read-only `research-delegate`. Но никто не запускает свежую сессию «посмотри дифф и найди, что тесты не поймали».
3. **Witness-проверки** (другая модель пытается сломать сборку) — нет; частично её роль играет red-фаза `agent_self_check`.

## Что можно встроить

### 1. Typecheck после правки TS/TSX — продолжение существующего гейта

- Место: `task-readiness.ts`, рядом с проверкой свежести доказательств.
- Условие: если после последней правки `.ts/.tsx` есть только тесты/сборка и в проекте есть скрипт `typecheck`, — не отпускать до успешного typecheck на текущей ревизии.
- Свойства: ноль лишних вызовов модели, работает для любой модели, опирается на готовые `isVerificationCommand` и `project_verify`.
- Риск: в этом репозитории `pnpm typecheck` отдельная команда от `test`, поэтому правило нужно проверять на самом PIGUI.
- Проверка: тест на `task-readiness` — после `node --test` без typecheck гейт возвращает `continue: true`, после typecheck — отпускает; отдельные кейсы для loopback и облачной модели.

### 2. Опциональное ревью диффа «свежими глазами» — только по явному запросу

- Тонкая композиция готового: `git diff` + критерии/спека → read-only дочерняя ветка (по образцу `research-delegate` или `create_child_thread`) → список находок.
- Без автоматического запуска после каждой сборки, без копии рабочей папки и без своего бюджета ревью на первом шаге.
- Причина ограничений: иначе появится третья система контроля поверх `task_checklist` и `agent_self_check`.
- Проверка: сценарий в `tests/core` на реальном Electron — ветка запускается только по запросу, находки возвращаются в родителя, рабочая папка не меняется.

## Что не переносить

- `modulator spec/build/review` целиком — дублирует `agent_self_check` (plan), `task_checklist` и скилл `writing-plans`, добавит второй конкурирующий workflow в UI.
- `pack.json` с SHA-256-доверием — правила уже живут в `AGENTS.md` и `project-notes`; отдельный формат — лишний слой.
- Установку самого Modulator сейчас — нужен Pi ≥ 1.12 при установленном `pi-coding-agent` 1.4.0; его скиллы и сообщения в UI конфликтуют с нашими расширениями и границей renderer/preload.

## Итог

Из принципов Modulator в PIGUI уже есть всё универсальное: подсказки при ошибках, выгрузка логов, блокировки, гейт завершения, замер. Незакрыты два пункта: обязательный typecheck для TS (встроить сразу как условие существующего гейта) и разовое изолированное ревью (по явному запросу и только после замера пользы).
