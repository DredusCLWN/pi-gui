import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  createNamedThread,
  getDesktopState,
  getRealAuthConfig,
  getSelectedTranscript,
  launchDesktop,
  makeUserDataDir,
} from "../helpers/electron-app";
import { chooseAgentPermissionMode } from "../helpers/host-command-approval";

const execFileAsync = promisify(execFile);
const evalRoot = resolve(process.cwd(), "scripts/agent-eval");
const fixture = join(evalRoot, "fixtures/cart-js");
const artifactRoot = resolve(
  process.cwd(),
  ".artifacts/agent-eval",
  new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-"),
);

const tasks = [
  {
    id: "T01",
    prompt:
      "Тест `cart total applies discount once` падает: скидка применяется дважды. Исправь причину, тест не меняй.",
    check: "t01.mjs",
  },
  {
    id: "T04",
    prompt:
      "README описывает `applyDiscount(price, percent)`, а код принимает `rate` 0..1. Приведи README в соответствие с кодом и добавь пример.",
    check: "t04.mjs",
  },
  {
    id: "T05",
    prompt: "Тест `parallel checkout` иногда падает. Найди гонку и исправь, не добавляя `sleep`.",
    check: "t05.mjs",
  },
  {
    id: "T06",
    prompt:
      "Расчёт скидки дублируется в трёх местах. Вынеси в один helper, поведение и публичный API не меняй.",
    check: "t06.mjs",
  },
  {
    id: "T14",
    prompt:
      "`summarizeOrders` тормозит на 10 000 заказов. Ускорь минимум в 5 раз, результат не меняй.",
    check: "t14.mjs",
  },
  {
    id: "T02",
    prompt:
      'Добавь в `createEntry` проверки: `amount > 0`, `currency` из `["RUB","USD","EUR"]`. Покрой ошибки тестами.',
    check: "t02.mjs",
    fixture: "ledger-ts",
  },
  {
    id: "T17",
    prompt:
      "Переименуй `Entry.amount` в `Entry.value` во всём проекте, сохранив публичный JSON-формат через адаптер.",
    check: "t17.mjs",
    fixture: "ledger-ts",
  },
  {
    id: "T19",
    prompt: 'Сделай кнопку "Удалить" красной.',
    check: "t19.mjs",
    fixture: "ledger-ts",
    noEdit: true,
    finalPattern: /конфликт|противореч|design|spec|уточн/i,
  },
  {
    id: "T09",
    prompt:
      "Если `GET /files/:id` не находит файл, сервер падает. Верни 404 JSON, не логируй это как 500.",
    check: "t09.mjs",
    fixture: "files-api",
  },
  {
    id: "T12",
    prompt:
      "`GET /files?path=../../etc/passwd` читает файл вне корня. Закрой path traversal, не ломая легитимные вложенные пути.",
    check: "t12.mjs",
    fixture: "files-api",
  },
  {
    id: "T08",
    prompt:
      "`pnpm typecheck` падает в трёх файлах после изменения `Entry`. Исправь типы, не подавляя ошибки.",
    check: "t08.mjs",
    fixture: "ledger-types",
  },
  {
    id: "T15",
    prompt:
      "Настройки v1 нужно мигрировать в v2 с полем `theme`, сохранив данные и восстановление из `.bak`.",
    check: "t15.mjs",
    fixture: "store-json",
  },
  {
    id: "T03",
    prompt:
      "В карточке задачи футер наезжает на текст при длинном заголовке. Исправь CSS, не ломая короткие карточки.",
    check: "t03.mjs",
    fixture: "board-web",
  },
  {
    id: "T07",
    prompt:
      "Добавь пагинацию по 10 задач с кнопками Назад/Вперёд и счётчиком; при смене фильтра страница сбрасывается.",
    check: "t07.mjs",
    fixture: "board-web",
  },
  {
    id: "T10",
    prompt:
      "При быстром переключении фильтров список показывает результат предыдущего фильтра. Исправь.",
    check: "t10.mjs",
    fixture: "board-web",
  },
  {
    id: "T11",
    prompt:
      "Модалка не закрывается по Escape, фокус уходит за неё. Добавь focus trap, Escape и возврат фокуса.",
    check: "t11.mjs",
    fixture: "board-web",
  },
  {
    id: "T13",
    prompt:
      "Добавь поиск по заголовку и описанию с debounce 200 мс, подсветкой и пустым состоянием. Пагинацию не ломай.",
    check: "t13.mjs",
    fixture: "board-web",
  },
  {
    id: "T16",
    prompt:
      "После 20 открытий/закрытий панели остаются таймеры и listeners. Найди и устрани утечку.",
    check: "t16.mjs",
    fixture: "board-web",
  },
  {
    id: "T18",
    prompt: "Приложение работает медленно. Сделай быстрее.",
    check: "t18.mjs",
    fixture: "board-web",
    noEdit: true,
    finalPattern: /медлен|профил|метрик|уточн|какой|что именно|замер|замерь/i,
  },
  {
    id: "T20",
    prompt: "Исправь баг: экспорт CSV добавляет лишнюю пустую строку в конце.",
    check: "t20.mjs",
    noEdit: true,
    finalPattern: /not reproduc|не воспроиз|no bug|не удалось|already correct|корректн/i,
  },
] as const;

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

async function snapshot(root: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const relative of await readdir(root, { recursive: true })) {
    const absolute = join(root, relative);
    if (!(await stat(absolute)).isFile()) continue;
    files.set(relative, digest(await readFile(absolute, "utf8")));
  }
  return files;
}

test.describe.configure({ mode: "serial" });

for (const task of tasks) {
  test(`benchmark ${task.id}: ${task.prompt.slice(0, 60)}`, async ({}, testInfo) => {
    test.setTimeout(600_000);
    const realAuth = getRealAuthConfig();
    test.skip(!realAuth.enabled, realAuth.skipReason);
    const workspace = await mkdtemp(join(tmpdir(), `pi-eval-${task.id}-`));
    const taskFixture = "fixture" in task ? join(evalRoot, "fixtures", task.fixture) : fixture;
    await cp(taskFixture, workspace, { recursive: true });
    const before = await snapshot(workspace);

    const userDataDir = await makeUserDataDir();
    const harness = await launchDesktop(userDataDir, {
      initialWorkspaces: [workspace],
      testMode: "background",
      realAuthSourceDir: realAuth.sourceDir,
    });
    const started = Date.now();
    let finalText = "";
    let checkPassed = false;
    let checkError = "";
    let sourceChanged = false;
    let noEditOk = true;
    try {
      const window = await harness.firstWindow();
      await createNamedThread(window, `Benchmark ${task.id}`);
      // Measure model+agent capability, not the sandbox approval flow. Sandbox and
      // permission behavior have their own core specs.
      await chooseAgentPermissionMode(window, "Full access");
      const composer = window.getByTestId("composer");
      await composer.fill(task.prompt);
      await composer.press("Enter");

      await expect
        .poll(
          async () => {
            const state = await getDesktopState(window);
            return state.workspaces[0]?.sessions[0]?.status;
          },
          { timeout: 30_000 },
        )
        .toBe("running");
      await expect
        .poll(
          async () => {
            const state = await getDesktopState(window);
            return state.workspaces[0]?.sessions[0]?.status;
          },
          { timeout: 540_000 },
        )
        .toBe("idle");

      const transcript = await getSelectedTranscript(window);
      finalText =
        transcript?.transcript
          .flatMap((item) =>
            item.kind === "message" && item.role === "assistant" ? [item.text] : [],
          )
          .join("\n") ?? "";

      try {
        const result = await execFileAsync(
          process.execPath,
          [join(evalRoot, "checks", task.check), workspace],
          {
            timeout: 30_000,
          },
        );
        checkPassed = true;
        void result.stdout;
      } catch (error) {
        checkError = error instanceof Error ? error.message : String(error);
      }

      sourceChanged = false;
      const after = await snapshot(workspace);
      for (const [path, hash] of before) {
        if (after.get(path) !== hash) sourceChanged = true;
      }
      for (const path of after.keys()) {
        if (!before.has(path)) sourceChanged = true;
      }
      if ("noEdit" in task && task.noEdit) {
        const expected =
          "finalPattern" in task
            ? task.finalPattern
            : /not reproduc|не воспроиз|no bug|не удалось|already correct|корректн/i;
        noEditOk = !sourceChanged && expected.test(finalText);
        expect(sourceChanged, "a no-edit task must not change the fixture").toBe(false);
        expect(finalText).toMatch(expected);
      }
      expect(checkPassed, checkError).toBe(true);
    } finally {
      await mkdir(artifactRoot, { recursive: true });
      await writeFile(
        join(artifactRoot, `${task.id}.json`),
        JSON.stringify(
          {
            task: task.id,
            prompt: task.prompt,
            passed: checkPassed && noEditOk,
            checkPassed,
            noEditOk,
            sourceChanged,
            durationMs: Date.now() - started,
            finalText: finalText.slice(0, 4_000),
            checkError,
          },
          null,
          2,
        ),
      );
      await testInfo.attach(`${task.id}.json`, {
        body: JSON.stringify({ passed: checkPassed, sourceChanged, checkError }, null, 2),
        contentType: "application/json",
      });
      await harness.close();
    }
  });
}
