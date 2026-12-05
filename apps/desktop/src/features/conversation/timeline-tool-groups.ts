import type { DisplayTimelineItem, TimelineToolCall } from "../../../contracts/timeline-types";
import { toolFilePath } from "./tool-file-path";
import { toolOutputImages } from "./tool-output-images";

export function groupCompletedTools(
  items: readonly DisplayTimelineItem[],
): readonly DisplayTimelineItem[] {
  const result: DisplayTimelineItem[] = [];
  let calls: TimelineToolCall[] = [];
  const flush = () => {
    const first = calls[0];
    if (first)
      result.push(calls.length === 1 ? first : { kind: "tool-group", id: first.id, calls });
    calls = [];
  };
  for (const item of items) {
    if (
      item.kind === "tool" &&
      item.status === "success" &&
      toolOutputImages(item.output).length === 0
    ) {
      calls.push(item);
    } else {
      flush();
      result.push(item);
    }
  }
  flush();
  return result;
}

export const toolGroupExpansionId = (callId: string): string => `tool-group:${callId}`;

export function toolGroupCounts(calls: readonly TimelineToolCall[]) {
  let commands = 0;
  let explored = 0;
  let other = 0;
  const files = new Set<string>();
  for (const call of calls) {
    if (["bash", "powershell", "shell", "exec", "terminal"].includes(call.toolName)) {
      commands += 1;
    } else if (
      ["read", "grep", "find", "ls", "project_pointers", "tool_search"].includes(call.toolName)
    ) {
      explored += 1;
    } else if (["edit", "write"].includes(call.toolName) && toolFilePath(call.input)) {
      files.add(toolFilePath(call.input).replaceAll("\\", "/").replace(/^\.\//, ""));
    } else {
      other += 1;
    }
  }
  return { commands, explored, changed: files.size, other };
}
