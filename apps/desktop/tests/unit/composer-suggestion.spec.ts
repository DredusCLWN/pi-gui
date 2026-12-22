import { expect, test } from "@playwright/test";
import {
  composerPlaceholderKey,
  suggestComposerContinuation,
  suggestComposerPrompt,
} from "../../src/features/conversation/composer-suggestion";

test("composer suggestions stay empty for incomplete or arbitrary drafts", () => {
  for (const draft of [
    "",
    "   ",
    "привет мир",
    "12345",
    "/статус",
    "исправь.",
    "fix!",
    "строка\nвторая",
    "x".repeat(241),
    "про",
    "исправь ошибку в",
    "исправь ошибку и",
    "исправь ошибку. Потом",
    "исправь ошибку:",
    "fix the bug in",
    "fix the bug and",
    "fix the bug. Then",
    "fix the bug:",
  ]) {
    expect(suggestComposerContinuation(draft), JSON.stringify(draft)).toBeUndefined();
  }
});

test("Russian prompt intents get grammatical continuations instead of random text", () => {
  expect(suggestComposerContinuation("исп")).toBe(
    "равь ошибку и добавь проверку, которая её ловит",
  );
  expect(suggestComposerContinuation("исправь")).toBe(
    " ошибку и добавь проверку, которая её ловит",
  );
  expect(suggestComposerContinuation("исправь ")).toBe(
    "ошибку и добавь проверку, которая её ловит",
  );
  expect(suggestComposerContinuation("исправь ошибку")).toBe(
    " и добавь проверку, которая это ловит",
  );
  expect(suggestComposerContinuation("исправь ошибку", { status: "failed" })).toBe(
    " и проверь, что последняя ошибка больше не повторяется",
  );
  expect(suggestComposerContinuation("исправь", { lastRunOutcome: "failed" })).toBe(
    " ошибку и проверь, что она больше не повторяется",
  );
  expect(suggestComposerContinuation("исправь и добавь тест")).toBe(" и убедись, что всё проходит");
  expect(suggestComposerContinuation("добавь")).toBe(" тест на этот сценарий и прогони проверки");
  expect(suggestComposerContinuation("добавь тест")).toBe(
    " на этот сценарий и убедись, что он падает без исправления",
  );
  expect(suggestComposerContinuation("добавь кнопку")).toBe(
    " — проверь на реальном Electron и приложи скриншот",
  );
  expect(suggestComposerContinuation("проверь")).toBe(" изменения и запусти нужные проверки");
  expect(suggestComposerContinuation("проверь тесты")).toBe(" и покажи результат");
  expect(suggestComposerContinuation("запусти")).toBe(" нужные проверки и покажи результат");
  expect(suggestComposerContinuation("запусти тесты")).toBe(" и покажи результат");
  expect(suggestComposerContinuation("продолжи")).toBe(" с места остановки и проверь результат");
  expect(suggestComposerContinuation("продолжи", { status: "failed" })).toBe(
    " с места ошибки и проверь исправление",
  );
  expect(suggestComposerContinuation("продолжи работу")).toBe(" и проверь результат");
  expect(suggestComposerContinuation("давай пров")).toBe("ерь изменения и запусти нужные проверки");
  expect(suggestComposerContinuation("давай проверь")).toBe(" изменения и запусти нужные проверки");
  expect(suggestComposerContinuation("давай проверь тесты")).toBe(" и покажи результат");
  expect(suggestComposerContinuation("объясни")).toBe(
    " причину и предложи минимальное исправление",
  );
  expect(suggestComposerContinuation("объясни баг")).toBe(" и предложи минимальное исправление");
  expect(suggestComposerContinuation("сравни")).toBe(" результаты до и после и покажи разницу");
  expect(suggestComposerContinuation("сравни сборки")).toBe(" и покажи разницу");
  expect(suggestComposerContinuation("посмотри")).toBe(
    " на текущие изменения и предложи следующий шаг",
  );
  expect(suggestComposerContinuation("посмотри файл")).toBe(" и предложи следующий шаг");
  expect(suggestComposerContinuation("посмотри", { hasAttachments: true })).toBe(
    " на вложение и опиши, что на нём",
  );
  expect(suggestComposerContinuation("начни")).toBe(" с чтения текущего кода и проверки гипотезы");
  expect(suggestComposerContinuation("давай начни с")).toBe(
    " чтения текущего кода и проверки гипотезы",
  );
  expect(suggestComposerContinuation("переименуй")).toBe(" объект и обнови все использования");
  expect(suggestComposerContinuation("переименуй функцию")).toBe(" и обнови все использования");
  expect(suggestComposerContinuation("без ослабления")).toBe(" проверок");
  expect(suggestComposerContinuation("исправь ошибки без ослабления")).toBe(" проверок");
  expect(suggestComposerContinuation("убедись, что")).toBe(" тесты проходят");
  expect(suggestComposerContinuation("проверь, что")).toBe(" ничего не сломалось");
});

test("English prompt intents follow the draft language and context", () => {
  expect(suggestComposerContinuation("fix")).toBe(
    " the bug and add a regression check that catches it",
  );
  expect(suggestComposerContinuation("fix the bug")).toBe(" and add a check that catches it");
  expect(suggestComposerContinuation("fix", { status: "failed" })).toBe(
    " the bug and verify it no longer reproduces",
  );
  expect(suggestComposerContinuation("fix the test")).toBe(" and verify everything still passes");
  expect(suggestComposerContinuation("add")).toBe(
    " a regression test for this case and run the checks",
  );
  expect(suggestComposerContinuation("add test")).toBe(
    " for this case and verify it fails without the fix",
  );
  expect(suggestComposerContinuation("check")).toBe(" the changes and run the relevant checks");
  expect(suggestComposerContinuation("check tests")).toBe(" and show the result");
  expect(suggestComposerContinuation("run tests")).toBe(" and show the result");
  expect(suggestComposerContinuation("continue")).toBe(
    " from where it stopped and verify the result",
  );
  expect(suggestComposerContinuation("please fix the bug")).toBe(
    " and add a check that catches it",
  );
  expect(suggestComposerContinuation("please fix the test")).toBe(
    " and verify everything still passes",
  );
  expect(suggestComposerContinuation("inspect")).toBe(
    " the current changes and suggest the next step",
  );
  expect(suggestComposerContinuation("inspect", { hasAttachments: true })).toBe(
    " the attachment and describe what is shown",
  );
  expect(suggestComposerContinuation("without weakening")).toBe(" the checks");
  expect(suggestComposerContinuation("fix the bug without weakening")).toBe(" the checks");
});

test("arbitrary prompts get a contextual next-step hint instead of random text", () => {
  expect(
    suggestComposerContinuation(
      "я начинай вводить текст и у меня они не появляются вообще. ни при вводе ни при пустом сообщении",
    ),
  ).toBe(" — исправь причину и добавь проверку");
  expect(suggestComposerContinuation("the button does not work")).toBe(
    " — fix the cause and add a check",
  );
  expect(suggestComposerContinuation("приложение стало медленным")).toBe(
    " — измерь до и после и покажи цифры",
  );
  expect(suggestComposerContinuation("после загрузки память выросла")).toBe(
    " — проверь память до и после и устрани причину",
  );
  expect(suggestComposerContinuation("привет мир")).toBeUndefined();
});

test("empty composer prompt suggestion follows session context", () => {
  expect(suggestComposerPrompt({}, "en")).toBe(
    "Review the changes, run the relevant checks, and show the result",
  );
  expect(suggestComposerPrompt({ status: "failed" }, "ru")).toBe(
    "Разбери последнюю ошибку, исправь причину и проверь результат тестами",
  );
  expect(suggestComposerPrompt({ status: "running" }, "en")).toBe(
    "Check the current progress and suggest the next step",
  );
  expect(suggestComposerPrompt({ lastRunOutcome: "stopped" }, "ru")).toBe(
    "Продолжи с места остановки и проверь результат",
  );
  expect(suggestComposerPrompt({ hasAttachments: true }, "en")).toBe(
    "Describe the attachment and suggest the next step",
  );
  expect(suggestComposerPrompt({ isNewThread: true }, "en")).toBe(
    "Inspect the project and suggest the next steps",
  );
});

test("composer placeholder follows the session state", () => {
  expect(composerPlaceholderKey({ status: "failed" })).toBe("shell.composer.placeholder.failed");
  expect(composerPlaceholderKey({ lastRunOutcome: "failed" })).toBe(
    "shell.composer.placeholder.failed",
  );
  expect(composerPlaceholderKey({ status: "running" })).toBe("shell.composer.placeholder.running");
  expect(composerPlaceholderKey({ activityPhase: "retrying" })).toBe(
    "shell.composer.placeholder.running",
  );
  expect(composerPlaceholderKey({ lastRunOutcome: "stopped" })).toBe(
    "shell.composer.placeholder.resume",
  );
  expect(composerPlaceholderKey({ lastRunOutcome: "completed" })).toBe(
    "shell.ask.pi.to.inspect.the.repo.run.a.fix.or.continue.the.current.thread",
  );
});
