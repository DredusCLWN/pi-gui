/**
 * Deterministic procedure metrics from session JSONL lines.
 * Hits: a `procedure_notes` select that matched a fresh procedure.
 * Fallbacks: a select that reported falling back to the ordinary agent.
 * No model call, no heuristics beyond the tool's own output text.
 */
export function countProcedureOutcomes(lines) {
  const selects = new Set();
  let hits = 0;
  let fallbacks = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type !== "message") continue;
    const message = entry.message;
    if (!message) continue;
    if (message.role === "assistant" && Array.isArray(message.content)) {
      for (const part of message.content) {
        if (
          (part?.type === "toolCall" || part?.type === "tool_call") &&
          part.name === "procedure_notes" &&
          part.arguments?.action === "select" &&
          typeof part.id === "string"
        ) {
          selects.add(part.id);
        }
      }
      continue;
    }
    if (message.role !== "toolResult" || message.toolName !== "procedure_notes") continue;
    if (!selects.has(message.toolCallId)) continue;
    const text = Array.isArray(message.content)
      ? message.content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
      : "";
    if (/Fall back to the ordinary agent/i.test(text)) fallbacks += 1;
    else if (message.isError !== true) hits += 1;
  }
  return { hits, fallbacks };
}
