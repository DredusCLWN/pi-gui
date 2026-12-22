import type { SessionRecord } from "../../../contracts/desktop-state";
import type { MessageKey } from "../../i18n/catalog";
import { translatorFor, type Translate } from "../../i18n/translate";

export interface ComposerSuggestionContext {
  readonly status?: SessionRecord["status"];
  readonly lastRunOutcome?: SessionRecord["lastRunOutcome"];
  readonly activityPhase?: SessionRecord["activityPhase"];
  readonly retry?: SessionRecord["retry"];
  readonly hasAttachments?: boolean;
}

type SuggestionLanguage = "ru" | "en";

interface TailContext {
  readonly body: string;
  readonly lowerDraft: string;
  readonly context: ComposerSuggestionContext;
  readonly t: Translate;
}

interface SuggestionRule {
  readonly triggers: Readonly<Record<SuggestionLanguage, readonly string[]>>;
  readonly tail: (context: TailContext) => string | undefined;
}

const MAX_SUGGESTION_DRAFT_LENGTH = 140;
const MIN_PARTIAL_TRIGGER_LENGTH = 3;

const CHECKS_PATTERN = /(проверк|check)/i;
const TESTS_PATTERN = /(тест|test)/i;

const RULES: readonly SuggestionRule[] = [
  {
    triggers: { ru: ["исправь", "почини"], en: ["fix", "repair"] },
    tail: ({ body, lowerDraft, context, t }) => {
      if (CHECKS_PATTERN.test(lowerDraft) || TESTS_PATTERN.test(lowerDraft)) {
        return t("composer.suggestion.fix.checked");
      }
      const failed = context.status === "failed" || context.lastRunOutcome === "failed";
      if (failed) {
        return t(
          body ? "composer.suggestion.fix.failedObject" : "composer.suggestion.fix.failedBare",
        );
      }
      return t(body ? "composer.suggestion.fix.object" : "composer.suggestion.fix.bare");
    },
  },
  {
    triggers: { ru: ["добавь"], en: ["add"] },
    tail: ({ body, lowerDraft, t }) => {
      if (CHECKS_PATTERN.test(lowerDraft)) return t("composer.suggestion.add.checked");
      if (TESTS_PATTERN.test(lowerDraft)) return t("composer.suggestion.add.test");
      return body ? undefined : t("composer.suggestion.add.bare");
    },
  },
  {
    triggers: { ru: ["проверь"], en: ["check", "verify"] },
    tail: ({ body, t }) =>
      body ? t("composer.suggestion.check.tests") : t("composer.suggestion.check.bare"),
  },
  {
    triggers: { ru: ["запусти"], en: ["run"] },
    tail: ({ body, t }) =>
      body ? t("composer.suggestion.run.tests") : t("composer.suggestion.run.bare"),
  },
  {
    triggers: { ru: ["продолжи"], en: ["continue", "resume"] },
    tail: ({ body, context, t }) => {
      if (body) return undefined;
      return context.status === "failed" || context.lastRunOutcome === "failed"
        ? t("composer.suggestion.continue.failed")
        : t("composer.suggestion.continue.general");
    },
  },
  {
    triggers: { ru: ["объясни"], en: ["explain"] },
    tail: ({ body, t }) =>
      t(body ? "composer.suggestion.explain.object" : "composer.suggestion.explain"),
  },
  {
    triggers: { ru: ["найди"], en: ["find"] },
    tail: ({ body, t }) => t(body ? "composer.suggestion.find.object" : "composer.suggestion.find"),
  },
  {
    triggers: { ru: ["сравни"], en: ["compare"] },
    tail: ({ body, t }) =>
      t(body ? "composer.suggestion.compare.object" : "composer.suggestion.compare"),
  },
  {
    triggers: { ru: ["протестируй"], en: ["test"] },
    tail: ({ body, t }) => t(body ? "composer.suggestion.test.object" : "composer.suggestion.test"),
  },
  {
    triggers: { ru: ["посмотри"], en: ["inspect"] },
    tail: ({ body, context, t }) => {
      if (body) return t("composer.suggestion.inspect.object");
      return t(
        context.hasAttachments
          ? "composer.suggestion.inspect.attachment"
          : "composer.suggestion.inspect",
      );
    },
  },
  {
    triggers: { ru: ["начни"], en: ["start"] },
    tail: ({ body, t }) => (body ? undefined : t("composer.suggestion.start")),
  },
  {
    triggers: { ru: ["сделай", "реализуй"], en: ["implement"] },
    tail: ({ body, t }) => (body ? undefined : t("composer.suggestion.implement")),
  },
  {
    triggers: { ru: ["обнови"], en: ["update"] },
    tail: ({ body, t }) =>
      t(body ? "composer.suggestion.update.object" : "composer.suggestion.update"),
  },
  {
    triggers: { ru: ["убери", "удали"], en: ["remove", "delete"] },
    tail: ({ body, t }) =>
      t(body ? "composer.suggestion.remove.object" : "composer.suggestion.remove"),
  },
  {
    triggers: { ru: ["переименуй"], en: ["rename"] },
    tail: ({ body, t }) =>
      t(body ? "composer.suggestion.rename" : "composer.suggestion.rename.bare"),
  },
  {
    triggers: { ru: ["задокументируй"], en: ["document"] },
    tail: ({ body, t }) =>
      t(body ? "composer.suggestion.document.object" : "composer.suggestion.document"),
  },
];

const PHRASE_RULES: ReadonlyArray<{
  readonly suffix: Readonly<Record<SuggestionLanguage, string>>;
  readonly key: MessageKey;
}> = [
  {
    suffix: { ru: "без ослабления", en: "without weakening" },
    key: "composer.suggestion.phrase.withoutWeakening",
  },
  {
    suffix: { ru: "без изменения", en: "without changing" },
    key: "composer.suggestion.phrase.withoutChanging",
  },
  {
    suffix: { ru: "убедись, что", en: "make sure" },
    key: "composer.suggestion.phrase.makeSure",
  },
  {
    suffix: { ru: "проверь, что", en: "check that" },
    key: "composer.suggestion.phrase.checkThat",
  },
];

const ALLOWED_LEAD_INS: Readonly<Record<SuggestionLanguage, ReadonlySet<string>>> = {
  ru: new Set(["давай", "пожалуйста", "теперь", "можешь", "можешь пожалуйста"]),
  en: new Set(["please", "now", "let's", "lets", "can you", "could you"]),
};

function languageForDraft(draft: string): SuggestionLanguage | undefined {
  const firstLetter = draft.match(/[A-Za-zА-Яа-яЁё]/)?.[0];
  if (!firstLetter) return undefined;
  return /[А-Яа-яЁё]/.test(firstLetter) ? "ru" : "en";
}

function hasAllowedLeadIn(language: SuggestionLanguage, leading: string): boolean {
  return leading.length === 0 || ALLOWED_LEAD_INS[language].has(leading);
}

function appendTail(draft: string, tail: string): string {
  return `${/\s$/.test(draft) ? "" : " "}${tail}`;
}

function matchesPhraseSuffix(lowerDraft: string, suffix: string): boolean {
  if (!lowerDraft.endsWith(suffix)) return false;
  const before = lowerDraft[lowerDraft.length - suffix.length - 1];
  return before === undefined || /[\s,;:]/.test(before);
}

interface TriggerMatch {
  readonly rule: SuggestionRule;
  readonly body: string;
}

function findRuleForWord(language: SuggestionLanguage, word: string): SuggestionRule | undefined {
  return RULES.find((rule) => rule.triggers[language].includes(word));
}

function findStartTrigger(
  language: SuggestionLanguage,
  lowerDraft: string,
): TriggerMatch | undefined {
  for (const rule of RULES) {
    for (const trigger of rule.triggers[language]) {
      if (lowerDraft === trigger) {
        return { rule, body: "" };
      }
      if (lowerDraft.startsWith(`${trigger} `)) {
        return {
          rule,
          body: lowerDraft.slice(trigger.length + 1).trim(),
        };
      }
    }
  }
  return undefined;
}

/**
 * Deterministic inline completion for the composer. It only answers a small set of
 * recognised prompt intents (and a few exact phrase endings), so an arbitrary draft
 * never gets a random continuation. The returned string is appended to the draft;
 * it never includes the already typed text.
 */
export function suggestComposerContinuation(
  draft: string,
  context: ComposerSuggestionContext = {},
): string | undefined {
  if (!draft.trim() || draft.includes("\n")) return undefined;
  const normalized = draft.trimEnd();
  if (normalized.length > MAX_SUGGESTION_DRAFT_LENGTH) return undefined;
  if (normalized.startsWith("/") || /[.!?…]$/.test(normalized)) return undefined;

  const language = languageForDraft(normalized);
  if (!language) return undefined;
  const lower = normalized.toLowerCase();
  const trailingSpace = normalized.length !== draft.length;
  const t = translatorFor(language);

  for (const phrase of PHRASE_RULES) {
    const suffix = phrase.suffix[language];
    if (matchesPhraseSuffix(lower, suffix)) {
      return appendTail(draft, t(phrase.key));
    }
  }

  const startMatch = findStartTrigger(language, lower);
  if (startMatch) {
    const tail = startMatch.rule.tail({
      body: startMatch.body,
      lowerDraft: lower,
      context,
      t,
    });
    return tail ? appendTail(draft, tail) : undefined;
  }

  for (const tokenMatch of lower.matchAll(/[a-zа-яё]+/g)) {
    const token = tokenMatch[0];
    const rule = findRuleForWord(language, token);
    if (!rule) continue;
    const before = lower.slice(0, tokenMatch.index).trim().replace(/\s+/g, " ");
    if (!hasAllowedLeadIn(language, before)) continue;
    const body = lower.slice(tokenMatch.index + token.length).trim();
    const tail = rule.tail({ body, lowerDraft: lower, context, t });
    return tail ? appendTail(draft, tail) : undefined;
  }

  const lastWordMatch = /([A-Za-zА-Яа-яЁё]+)$/.exec(normalized);
  const lastWord = lastWordMatch?.[1];
  if (!lastWord) return undefined;
  const lastLower = lastWord.toLowerCase();
  const leading = lower.slice(0, lastWordMatch.index).trim().replace(/\s+/g, " ");
  if (!hasAllowedLeadIn(language, leading)) return undefined;
  if (trailingSpace || lastLower.length < MIN_PARTIAL_TRIGGER_LENGTH) return undefined;
  const prefixMatches: Array<{ readonly rule: SuggestionRule; readonly trigger: string }> = [];
  for (const rule of RULES) {
    for (const trigger of rule.triggers[language]) {
      if (trigger.length > lastLower.length && trigger.startsWith(lastLower)) {
        prefixMatches.push({ rule, trigger });
      }
    }
  }
  if (prefixMatches.length !== 1) return undefined;
  const match = prefixMatches[0]!;
  const tail = match.rule.tail({ body: "", lowerDraft: lower, context, t });
  if (!tail) return undefined;
  const remainder = match.trigger.slice(lastLower.length);
  return `${remainder} ${tail}`;
}

export function composerPlaceholderKey(
  context: Pick<ComposerSuggestionContext, "status" | "lastRunOutcome" | "activityPhase" | "retry">,
): MessageKey {
  if (context.status === "failed" || context.lastRunOutcome === "failed") {
    return "shell.composer.placeholder.failed";
  }
  if (context.status === "running" || context.activityPhase === "retrying" || context.retry) {
    return "shell.composer.placeholder.running";
  }
  if (context.lastRunOutcome === "stopped" || context.lastRunOutcome === "incomplete") {
    return "shell.composer.placeholder.resume";
  }
  return "shell.ask.pi.to.inspect.the.repo.run.a.fix.or.continue.the.current.thread";
}
