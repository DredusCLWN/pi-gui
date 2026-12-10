import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";

const MAX_QUESTION_LENGTH = 500;
const MAX_OPTION_LENGTH = 200;
const MAX_OPTIONS = 8;
/** Card action labels are capped by the card parser; the full question stays in `title`. */
const MAX_ACTION_LABEL_LENGTH = 80;

/**
 * Lets the model ask the user a question with clickable answers. The question is drawn as an
 * interactive card in the chat (`pi-gui.card` with a `question` action); each answer the user
 * picks or types is sent back as their next message, so the model receives it as a user turn.
 *
 * The tool returns immediately: the model ends its turn and waits for the answer to arrive as
 * the user's next message, rather than blocking the run on a click.
 *
 * Only one question may be pending per run. A model that needs several answers asks the next
 * one after the user replies, so the user answers questions one at a time instead of facing a
 * column of cards asked in the same turn.
 */
export const askUserExtension: ExtensionFactory = (pi) => {
  let questionPending = false;
  pi.on("agent_end", () => {
    questionPending = false;
  });
  pi.registerTool({
    name: "ask_user",
    label: "Ask user",
    description:
      "Ask the user one question with clickable answer options. The question appears as an interactive card in the chat; the user's answer arrives as their next message. Questions are shown one at a time: if you need several answers, ask the next question after the user answers this one. Use when you need a decision or missing information from the user and cannot proceed without it. End your turn after calling this and wait for the answer.",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          minLength: 1,
          maxLength: MAX_QUESTION_LENGTH,
          description: "The question to show the user",
        },
        options: {
          type: "array",
          minItems: 1,
          maxItems: MAX_OPTIONS,
          items: { type: "string", minLength: 1, maxLength: MAX_OPTION_LENGTH },
          description: "Clickable answer options; the user can also type a free-text answer",
        },
      },
      required: ["question", "options"],
    },
    async execute(_id, params, _signal, _update, _ctx) {
      const question = validateQuestion(params);
      const options = validateOptions(params);
      if (questionPending) {
        return {
          content: [
            {
              type: "text",
              text: "A question is already waiting for the user. Questions are shown one at a time: end your turn and ask this one after the user answers.",
            },
          ],
          details: undefined,
        };
      }
      questionPending = true;
      pi.appendEntry("pi-gui.card", {
        // A stable key per question: if the model re-asks the same question, the card updates
        // in place instead of stacking a duplicate row.
        key: `ask-${createHash("sha256").update(question).digest("hex").slice(0, 16)}`,
        title: question,
        tone: "neutral",
        rows: [],
        actions: [{ type: "question", label: actionLabel(question), options }],
      });
      return {
        content: [
          {
            type: "text",
            text: "The question is shown to the user as an interactive card. Their answer will arrive as their next message. End your turn and wait for it.",
          },
        ],
        details: undefined,
      };
    },
  });
};

interface AskUserParams {
  readonly question?: unknown;
  readonly options?: unknown;
}

function validateQuestion(params: AskUserParams): string {
  const question = typeof params.question === "string" ? params.question.trim() : "";
  if (!question) throw new Error("ask_user needs a non-empty question.");
  if (question.length > MAX_QUESTION_LENGTH)
    throw new Error(`The question must be at most ${MAX_QUESTION_LENGTH} characters.`);
  return question;
}

/** The action label, shortened to what a card action accepts; a long question keeps its title. */
function actionLabel(question: string): string {
  if (question.length <= MAX_ACTION_LABEL_LENGTH) return question;
  const head = Array.from(question)
    .slice(0, MAX_ACTION_LABEL_LENGTH - 1)
    .join("");
  return `${head.trimEnd()}…`;
}

function validateOptions(params: AskUserParams): readonly string[] {
  const raw = params.options;
  if (!Array.isArray(raw) || raw.length === 0)
    throw new Error("ask_user needs at least one answer option.");
  if (raw.length > MAX_OPTIONS) throw new Error(`ask_user accepts at most ${MAX_OPTIONS} options.`);
  return raw.map((option, index) => {
    const text = typeof option === "string" ? option.trim() : "";
    if (!text) throw new Error(`Option ${index + 1} must be a non-empty string.`);
    if (text.length > MAX_OPTION_LENGTH)
      throw new Error(`Option ${index + 1} must be at most ${MAX_OPTION_LENGTH} characters.`);
    return text;
  });
}
