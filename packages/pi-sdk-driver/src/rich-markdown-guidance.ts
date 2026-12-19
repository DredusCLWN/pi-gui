import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

const CHAT_RICH_OUTPUT_HINT =
  'Chat rich output (workspace files only, offline previews): `![caption](path.png)` also renders workspace .mp4/.webm video and .mp3/.wav audio; fenced `video`/`audio` (path + optional caption); `mermaid` diagrams; `diff`/`patch` colored diffs; `chart` JSON {type:"bar"|"line",labels,values|series,title?,unit?} or .csv/.tsv/.json path; `compare` two images (optional `| label`); `html preview`/`svg preview` sandboxed prototypes; .csv/.tsv/.json references render searchable sortable tables.';

/** Short, provider-independent guidance for the markdown media supported by PIGUI. */
export const richMarkdownGuidanceExtension: ExtensionFactory = (pi) => {
  pi.on("before_agent_start", (event) => {
    if (!event.systemPromptOptions.appendSystemPrompt.includes("Chat rich output")) {
      event.systemPromptOptions.appendSystemPrompt += `\n${CHAT_RICH_OUTPUT_HINT}`;
    }
  });
};
