import { expect, test } from "@playwright/test";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { separateOrderedLists } from "../../src/features/conversation/markdown-lists";

function parse(markdown: string) {
  return unified().use(remarkParse).use(remarkGfm).parse(markdown);
}

function nodeKinds(markdown: string): string[] {
  return parse(markdown).children.map((node) => {
    if (node.type === "list") {
      return `list:${node.ordered ? `ordered:${node.start}` : "unordered"}:${node.children.length}`;
    }
    return node.type;
  });
}

test("an ordered list starting above 1 after a label line becomes its own list", () => {
  const markdown = [
    "Full task list",
    "",
    "**New T22–T31**",
    "22. **T22** — Python",
    "23. **T23** — Rust",
    "24. **T24** — terminal",
  ].join("\n");
  expect(nodeKinds(markdown)).toEqual(["paragraph", "paragraph"]);
  expect(nodeKinds(separateOrderedLists(markdown))).toEqual([
    "paragraph",
    "paragraph",
    "list:ordered:22:3",
  ]);
});

test("a non-numbered list and a list starting at 1 keep their existing parsing", () => {
  const loose = "Label\n- first\n- second";
  expect(nodeKinds(loose)).toEqual(["paragraph", "list:unordered:2"]);
  const numbered = "Label\n1. first\n2. second";
  expect(nodeKinds(numbered)).toEqual(["paragraph", "list:ordered:1:2"]);
});

test("continuation items of an already parsed list are not split", () => {
  const markdown = "1. first\n2. second\n3. third";
  expect(nodeKinds(separateOrderedLists(markdown))).toEqual(["list:ordered:1:3"]);
});

test("fenced code keeps numbered lines verbatim", () => {
  const markdown = ["Intro", "```", "22. not a list", "```"].join("\n");
  expect(separateOrderedLists(markdown)).toBe(markdown);
});

test("CRLF line endings are preserved", () => {
  const markdown = "**Label**\r\n22. item one\r\n23. item two";
  expect(separateOrderedLists(markdown)).toBe("**Label**\r\n\r\n22. item one\r\n23. item two");
});
