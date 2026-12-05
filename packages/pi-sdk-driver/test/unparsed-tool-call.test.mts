import assert from "node:assert/strict";
import test from "node:test";
import { unparsedToolCallExtension } from "../dist/unparsed-tool-call.js";

await test("unexecuted standalone tool-call markup is explained without executing or retrying it", async () => {
  let handler: (event: unknown, ctx: unknown) => void = () => {};
  const notices: string[] = [];
  await unparsedToolCallExtension({
    on: (_name: string, callback: typeof handler) => {
      handler = callback;
    },
  } as never);
  const ctx = { ui: { notify: (message: string) => notices.push(message) } };
  handler(
    {
      messages: [
        {
          role: "assistant",
          content: [
            { type: "text", text: '<tool_call>{"name":"code","arguments":{}}</tool_call>' },
          ],
        },
      ],
    },
    ctx,
  );
  assert.equal(notices.length, 1);
  assert.match(notices[0]!, /not executed/);
  for (const text of [
    'An example: <tool_call>{"name":"code"}</tool_call>',
    '```xml\n<tool_call>{"name":"code"}</tool_call>\n```',
    "<tool_call>not JSON</tool_call>",
  ])
    handler({ messages: [{ role: "assistant", content: [{ type: "text", text }] }] }, ctx);
  assert.equal(notices.length, 1);
});
