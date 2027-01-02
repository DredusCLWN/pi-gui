/**
 * Addressable anchors over native Pi session history: a compaction summary or
 * a context pack links to entries by id, and the link can be dereferenced on
 * demand instead of copying full tool results into the summary. Nothing is
 * duplicated: the branch stays the source of truth.
 */
export interface ContextAnchor {
  readonly kind: "entry" | "toolResult";
  readonly ref: string;
  readonly chars: number;
}

export interface ContextAnchorInput {
  readonly kind: "entry" | "toolResult";
  readonly ref: string;
}

export interface ResolvedContextAnchor {
  readonly found: boolean;
  readonly text?: string;
  readonly chars?: number;
}

const MAX_ANCHOR_CHARS = 8000;
const MAX_ANCHORS = 40;

function messageText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const record = part as { type?: unknown; text?: unknown };
    if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
    else if (record.type === "toolCall" || record.type === "tool_use") {
      const tool = (record as { name?: unknown }).name;
      parts.push(`tool call: ${typeof tool === "string" ? tool : "unknown"}`);
    }
  }
  return parts.join("\n");
}

function bounded(text: string): string {
  return text.length > MAX_ANCHOR_CHARS
    ? `${text.slice(0, MAX_ANCHOR_CHARS)}\n…[anchor truncated]`
    : text;
}

/** Extracts bounded anchors (ids + sizes only, never full bodies). */
export function extractContextAnchors(branch: readonly unknown[]): readonly ContextAnchor[] {
  const anchors: ContextAnchor[] = [];
  for (const raw of branch) {
    if (anchors.length >= MAX_ANCHORS) break;
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as { type?: unknown; id?: unknown; message?: unknown };
    if (entry.type !== "message" || typeof entry.id !== "string" || !entry.id) continue;
    const message = entry.message as { role?: unknown; toolCallId?: unknown } | undefined;
    if (
      message?.role === "toolResult" &&
      typeof message.toolCallId === "string" &&
      message.toolCallId
    ) {
      anchors.push({
        kind: "toolResult",
        ref: message.toolCallId,
        chars: messageText(message).length,
      });
      continue;
    }
    anchors.push({ kind: "entry", ref: entry.id, chars: messageText(message).length });
  }
  return anchors;
}

/** Dereferences an anchor against the native branch; missing anchors stay missing. */
export function resolveContextAnchor(
  branch: readonly unknown[],
  anchor: ContextAnchorInput,
): ResolvedContextAnchor {
  for (const raw of branch) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as { type?: unknown; id?: unknown; message?: unknown };
    if (entry.type !== "message") continue;
    const message = entry.message as { role?: unknown; toolCallId?: unknown } | undefined;
    if (anchor.kind === "toolResult") {
      if (message?.role !== "toolResult" || message.toolCallId !== anchor.ref) continue;
      const text = bounded(messageText(message));
      return { found: true, text, chars: text.length };
    }
    if (entry.id !== anchor.ref) continue;
    const text = bounded(messageText(message));
    return { found: true, text, chars: text.length };
  }
  return { found: false };
}
