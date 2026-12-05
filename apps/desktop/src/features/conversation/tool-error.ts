import type { TimelineToolCall } from "../../../contracts/timeline-types";

export function toolFailure(item: TimelineToolCall): { title: string; summary: string } {
  const title = ["bash", "powershell", "shell", "exec", "terminal"].includes(item.toolName)
    ? "Command failed"
    : ["read", "grep", "find", "ls"].includes(item.toolName)
      ? "Read failed"
      : ["edit", "write"].includes(item.toolName)
        ? "File change failed"
        : "Tool failed";
  const output = item.output;
  let text = typeof output === "string" ? output : "";
  if (output && typeof output === "object" && "content" in output && Array.isArray(output.content))
    text = output.content
      .flatMap((part: unknown) =>
        part && typeof part === "object" && "text" in part && typeof part.text === "string"
          ? [part.text]
          : [],
      )
      .join("\n");
  const lines = (text || item.detail || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const significant =
    /(?:\b[\w.]*Error:|\b[\w.]*Exception:|ENOENT|EACCES|EPERM|permission denied|access is denied|not found|not recognized|timed out)/i;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]!;
    if (significant.test(line)) return { title, summary: shorten(line) };
  }
  const detail = item.detail?.trim();
  return {
    title,
    summary:
      detail && !/^[\[{'"_]/.test(detail)
        ? shorten(detail)
        : "The tool did not complete successfully. Expand details to inspect the original output.",
  };
}

function shorten(text: string): string {
  const clean = text.replace(/^[|│┃]\s*/u, "");
  return clean.length > 240 ? `${clean.slice(0, 237)}…` : clean;
}
