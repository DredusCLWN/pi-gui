import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { messageText } from "./session-supervisor-utils.js";

export const unparsedToolCallExtension: ExtensionFactory = (pi) => {
  pi.on("agent_end", (event, ctx) => {
    const last = [...event.messages].reverse().find((message) => message.role === "assistant");
    if (
      !last ||
      last.stopReason === "error" ||
      last.stopReason === "aborted" ||
      last.content.some((part) => part.type === "toolCall")
    )
      return;
    const text = messageText(last as unknown as Record<string, unknown>);
    const match = /^<tool_call>\s*(\{[\s\S]*\})\s*<\/tool_call>$/.exec(text);
    if (!match) return;
    let call: unknown;
    try {
      call = JSON.parse(match[1]!);
    } catch {
      return;
    }
    if (!call || typeof call !== "object" || !("name" in call) || typeof call.name !== "string")
      return;
    ctx.ui.notify(
      `The model returned tool-call markup as text. Tool '${call.name.slice(0, 80)}' was not executed. Ask the model to use a structured tool call.`,
      "warning",
    );
  });
};
