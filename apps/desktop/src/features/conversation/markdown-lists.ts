/**
 * CommonMark only lets an ordered list interrupt a paragraph when its first
 * marker is `1.`. Models routinely write a label line followed by a list that
 * starts at another number ("**T22–T31**\n22. …"), and remark then keeps the
 * whole block as one paragraph, so the items run together.
 *
 * A blank line before such a marker restores the intended list. Only a run of
 * at least two ordered items with the same delimiter is separated, so a wrapped
 * prose line that happens to start with a number stays part of its paragraph.
 * Lines inside code fences, existing list items, quoted blocks, or indented
 * continuations are left untouched.
 */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ORDERED_ITEM = /^ {0,3}(\d{1,9})([.)])(?:[ \t]+|$)/;
const ANY_LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/;

export function separateOrderedLists(markdown: string): string {
  if (!markdown.includes("\n")) {
    return markdown;
  }
  const newline = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const output: string[] = [];
  let fence: { readonly character: string; readonly length: number } | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (fence) {
      output.push(line);
      const close = FENCE_CLOSE.exec(line);
      const closing = close?.[1];
      if (closing && closing[0] === fence.character && closing.length >= fence.length) {
        fence = null;
      }
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    const opener = open?.[1];
    if (opener && !(opener[0] === "`" && (open?.[2] ?? "").includes("`"))) {
      fence = { character: opener[0] ?? "`", length: opener.length };
      output.push(line);
      continue;
    }
    if (needsSeparation(lines, index)) {
      output.push("");
    }
    output.push(line);
  }
  return output.join(newline);
}

function needsSeparation(lines: readonly string[], index: number): boolean {
  const marker = ORDERED_ITEM.exec(lines[index] ?? "");
  if (!marker || Number(marker[1]) === 1) {
    return false;
  }
  const delimiter = marker[2];
  const next = lines[index + 1];
  const nextMarker = next === undefined ? null : ORDERED_ITEM.exec(next);
  if (!nextMarker || nextMarker[2] !== delimiter) {
    return false;
  }
  const previous = lines[index - 1];
  if (previous === undefined || previous.trim() === "") {
    return false;
  }
  // A marker that directly follows another list item continues that list;
  // separating it would split a deliberately tight list.
  return !ANY_LIST_ITEM.test(previous);
}
