# Остаток работ — 2026-12-05

Состояние после двух параллельных потоков правок (локальный агент + Usage-статистика).
Проверки: драйвер `448/448`, desktop unit `516 passed / 3 skipped`, `typecheck` renderer и
electron чистый. **На реальном Electron ничего из этого ещё не прогонялось.**

## Сделано и закрыто тестами

| Пункт | Где | Проверка |
| --- | --- | --- |
| `build_state`: какой билд обслуживает чат (dev `out/` или packaged), время сборки и старта, нужен ли перезапуск | `packages/pi-sdk-driver/src/build-state.ts`, регистрация в `pi-addon-extensions.ts` | `test/build-state.test.mts` |
| Рабочий бюджет контекста локальных моделей: порог компакции 32 000 токенов вместо серверных 204 800 (`PI_GUI_LOCAL_CONTEXT_BUDGET` для замеров) | `local-context-budget.ts` | `test/local-context-budget.test.mts` |
| Классы shell-ошибок для правила «три одинаковых сбоя»: сбой считается по причине, а не по точному тексту | `local-only.ts` | `test/local-agent-workflow.test.mts` |
| `firstChunkMs` считается на каждое сообщение ассистента | `session-supervisor.ts` | `test/session-supervisor-persist.test.mts` |
| Прерванный ответ без текста не становится превью треда | `extractPreview` | `test/session-supervisor-utils.test.mts` |
| Переформулировка `next` больше не сбрасывает счётчик гейта «24 запроса» | `local-workflow-checkpoint.ts` | `test/local-workflow-checkpoint.test.mts` |
| `task_checklist`: для обновления достаточно `id` и статуса | `task-readiness.ts` | `test/task-readiness.test.mts` |
| Usage: `compaction`/`toolResult` относятся к последней модели чата; чаты в OS-temp не считаются; хранилище v3 с миграцией v2 | `apps/desktop/electron/usage-sessions.ts`, `usage-store.ts` | `tests/unit/usage-sessions.spec.ts`, `usage-stats-store.spec.ts` |
| Usage: `probe`, `infrastructure-fixture`, `unknown` и подобные исключены из карточек, графика и `modelTotals` | `contracts/usage-stats.ts`, `usage-store.ts`, `usage-stats-data.ts` | `tests/unit/usage-stats-data.spec.ts`, `usage-stats-store.spec.ts` |

## Осталось

### Требует замера или решения

1. **Стабильный префикс prompt-кэша (P1-10).** За сессию 01a245df 11.55M prompt-токенов, 42% без
   кэша: компакция и напоминания переписывают середину истории. Нужен замер `cacheRead` до/после на
   реальной модели, затем стабилизация изменяемых блоков в хвосте. Вслепую не менять.
2. **Детерминированный финальный отчёт при остановке (P2-20).** Правило в addendum есть, но при
   abort/блокировке модель не обязана назвать незавершённые критерии. Нужен gate в харнессе.
3. **Strata и `reasoning_effort`.** Провайдер не пробрасывает уровень, `off` не отключает
   рассуждения (180 thinking-блоков при `thinkingLevel: off`). Правка `models.json` лежит с бэкапом
   `models.json.bak-thinking-20261205-165347`, но повторное сохранение провайдера в настройках её
   перезапишет.

### Требует реального Electron

4. **Usage-панель** (фильтр автоматических моделей, карточки, пик дня) — юнит-тесты не заменяют
   проверку на реальной поверхности.
5. **Локальный агент**: `build_state` в живом чате, компакция на 32k, поведение при трёх shell-
   ошибках одного класса. Запускать на втором дисплее: `PI_APP_TEST_DISPLAY=secondary`.

### Тестовая инфраструктура

6. **63 сессии в `D:\Projects\AgentTestServices\data\{qa,tmp}`** всё ещё пишутся в пользовательский
   `~/.pi/agent/sessions`. Из статистики они исключены по имени модели, но корень — тесты должны
   работать в temp-профиле.
7. **Retired-чаты** сохраняют старые fixture-токены в хранилище; в UI они больше не видны, чистка
   хранилища не делалась.

### Долги вне текущего охвата

8. **CI/зависимости**: live/native/prod/perf ланы не вызываются в CI; `pnpm audit` — 233 адвизори
   (4 critical в prod); `.gitattributes` для CRLF-шума.
9. **Компакция, потерявшая пользовательский ответ** — внутри pi, отдельный механизм.
10. **Stall-guard на «почти одинаковые» успешные вызовы** — сейчас ловится по совпадению результата
    и по счётчику checkpoint (24 запроса); отдельная нормализация не делалась.

## Как воспроизвести проверки

```powershell
pnpm --filter @pi-gui/pi-sdk-driver build
pnpm --filter @pi-gui/pi-sdk-driver test          # 448
pnpm --filter @pi-gui/desktop typecheck
pnpm exec playwright test apps/desktop/tests/unit --workers=1 --retries=0   # 516 + 3 skipped
```

## Оговорки

- Бюджет контекста 32k — компромисс: ходы остаются ~30–40 с вместо 2–3 мин, но компакция теперь
  случается чаще. При потере качества поднять `PI_GUI_LOCAL_CONTEXT_BUDGET` (например, 48000).
- `build_state` сообщает только о процессе, в котором работает текущий чат; другие экземпляры
  `pi-gui` могут быть на другом билде.
- Коммит `wip(desktop)` — снимок незавершённой работы второго потока, а не проверенный результат.
