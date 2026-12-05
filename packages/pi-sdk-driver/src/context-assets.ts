import type { AgentSessionRuntime } from "@earendil-works/pi-coding-agent";
import type { JsonValue, JsonObject } from "@earendil-works/pi-ai";

type Messages = Parameters<
  AgentSessionRuntime["session"]["agent"]["streamFunction"]
>[1]["messages"];

const OMISSION_NOTICE =
  /^\[Historical data omitted from this request\. Recover with transcript_output\(\{[^{}\n]*\}\)(?:; load it with tool_search first)?\.\]$/;

/**
 * True only when the whole string is the notice that replaces an omitted write argument. A model may
 * copy that notice back as file content; code that merely quotes it is not a copy.
 */
export function isOmissionNotice(value: unknown): value is string {
  return typeof value === "string" && OMISSION_NOTICE.test(value.trim());
}

/** Request-only projection. Originals are recovered from sessionManager.getBranch(), never disk. */
export function compactHistoricalAssets(messages: Messages): Messages {
  const active = new Set<string>();
  for (const message of messages) {
    if (message.role !== "system") continue;
    for (const tool of message.toolsRemoved ?? []) active.delete(tool.name);
    for (const tool of message.toolsAdded ?? []) active.add(tool.name);
  }
  if (!active.has("tool_search") && !active.has("transcript_output")) return messages;
  const successful = new Set(
    messages
      .filter((message) => message.role === "toolResult" && message.isError === false)
      .map((message) => (message.role === "toolResult" ? message.toolCallId : "")),
  );
  const calls: string[] = [];
  for (const message of messages) {
    if (
      message.role !== "assistant" ||
      message.stopReason === "error" ||
      message.stopReason === "aborted"
    )
      continue;
    for (const call of message.content) {
      if (
        call.type === "toolCall" &&
        ["write", "edit"].includes(call.name) &&
        successful.has(call.id)
      )
        calls.push(call.id);
    }
  }
  const oldCalls = new Set(calls.slice(0, -2));
  const imageResults = messages.filter(
    (message) =>
      message.role === "toolResult" && message.content.some((part) => part.type === "image"),
  );
  const oldImages = new Set(imageResults.slice(0, -2));
  const notice = (params: Record<string, unknown>) =>
    `[Historical data omitted from this request. Recover with transcript_output(${JSON.stringify(params)})${active.has("transcript_output") ? "" : "; load it with tool_search first"}.]`;
  const shrink = (value: JsonValue, id: string, field: string): JsonValue => {
    if (typeof value !== "string" || value.length <= 2400) return value;
    const replacement = notice({ id, source: "arguments", field, offset: 0 });
    return replacement.length < value.length ? replacement : value;
  };
  return messages.map((message) => {
    if (message.role === "assistant") {
      let changed = false;
      const content = message.content.map((call) => {
        if (call.type !== "toolCall" || !oldCalls.has(call.id)) return call;
        const args = { ...call.arguments };
        if (call.name === "write" && args.content !== undefined)
          args.content = shrink(args.content, call.id, "/content");
        if (call.name === "edit") {
          for (const field of ["oldText", "newText"]) {
            const value = args[field];
            if (value !== undefined) args[field] = shrink(value, call.id, `/${field}`);
          }
          if (Array.isArray(args.edits))
            args.edits = (args.edits as JsonValue[]).map((edit, index) => {
              if (!edit || typeof edit !== "object" || Array.isArray(edit)) return edit;
              const row = edit as JsonObject;
              return {
                ...row,
                ...(row.oldText !== undefined
                  ? { oldText: shrink(row.oldText, call.id, `/edits/${index}/oldText`) }
                  : {}),
                ...(row.newText !== undefined
                  ? { newText: shrink(row.newText, call.id, `/edits/${index}/newText`) }
                  : {}),
              };
            });
        }
        if (JSON.stringify(args) === JSON.stringify(call.arguments)) return call;
        changed = true;
        return { ...call, arguments: args };
      });
      return changed ? { ...message, content } : message;
    }
    if (message.role !== "toolResult" || !oldImages.has(message)) return message;
    let imageIndex = 0;
    let changed = false;
    const content = message.content.map((part) => {
      if (part.type !== "image") return part;
      const text = notice({ id: message.toolCallId, source: "image", imageIndex: imageIndex++ });
      if (JSON.stringify(part).length <= text.length) return part;
      changed = true;
      return { type: "text" as const, text };
    });
    return changed ? { ...message, content } : message;
  });
}
