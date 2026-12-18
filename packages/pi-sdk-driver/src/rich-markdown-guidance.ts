import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

const CHAT_RICH_OUTPUT_HINT =
  'Chat rich output (workspace files only; previews have no network): markdown images `![caption](relative/path.png)` also render workspace .mp4/.webm videos and .mp3/.wav audio; fenced `video`/`audio` takes a workspace path plus optional caption; `mermaid` renders diagrams; `diff`/`patch` renders colored diff blocks; `chart` accepts JSON {type:"bar"|"line",labels,values|series,title?,unit?} or a workspace .csv/.tsv/.json path; `compare` takes two workspace image paths (optional `| label` each); `html preview` and `svg preview` render sandboxed interactive prototypes; referencing a workspace .csv/.tsv/.json file shows a searchable sortable table below the reply.';

/** Short, provider-independent guidance for the markdown media supported by PIGUI. */
export const richMarkdownGuidanceExtension: ExtensionFactory = (pi) => {
  pi.on("before_agent_start", (event) => {
    if (!event.systemPromptOptions.appendSystemPrompt.includes("Chat rich output")) {
      event.systemPromptOptions.appendSystemPrompt += `\n${CHAT_RICH_OUTPUT_HINT}`;
    }
  });
};
