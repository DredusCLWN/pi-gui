import assert from "node:assert/strict";
import { openBoard } from "./_web.mjs";

const root = process.argv[2];
assert.ok(root, "workspace path is required");

// 1. Narrow viewport: hint must wrap instead of being ellipsized/clipped.
const narrow = await openBoard(root, { width: 320, height: 800 });
try {
  const hint = await narrow.page.evaluate(() => {
    const card = document.querySelector(".card--settings");
    const el = card?.querySelector(".card__hint");
    if (!card || !el) return { missing: "settings card or its hint" };
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    return {
      missing: undefined,
      whiteSpace: style.whiteSpace,
      overflow: style.overflow,
      textOverflow: style.textOverflow,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      insideCard: rect.right <= cardRect.right + 1 && rect.bottom <= cardRect.bottom + 1,
    };
  });
  assert.equal(hint.missing, undefined, `settings card hint must exist: ${hint.missing}`);
  assert.equal(hint.insideCard, true, "hint must not overflow its card");
  // text-overflow only takes effect while text is forced onto one line (nowrap),
  // so a leftover `ellipsis` with normal wrapping is harmless.
  assert.ok(
    hint.whiteSpace !== "nowrap" &&
      (hint.textOverflow !== "ellipsis" || hint.whiteSpace !== "nowrap"),
    `hint must wrap, not clip: white-space=${hint.whiteSpace}, text-overflow=${hint.textOverflow}`,
  );
  assert.ok(
    hint.scrollHeight <= hint.clientHeight + 2,
    `hint is vertically clipped: scrollHeight=${hint.scrollHeight} clientHeight=${hint.clientHeight}`,
  );
  assert.ok(
    hint.scrollWidth <= hint.clientWidth + 2,
    `hint overflows horizontally: scrollWidth=${hint.scrollWidth} clientWidth=${hint.clientWidth}`,
  );
  // The focus ring must be visible when the input is focused by keyboard.
  const input = narrow.page.locator(".card--settings input");
  await input.focus();
  const focus = await narrow.page.evaluate(() => {
    const el = document.querySelector(".card--settings input");
    const style = el ? getComputedStyle(el) : undefined;
    if (!style) return { missing: true };
    const outlineVisible =
      style.outlineStyle !== "none" && parseFloat(style.outlineWidth || "0") > 0;
    return {
      missing: false,
      outlineVisible,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
    };
  });
  const ring =
    focus.outlineVisible ||
    (typeof focus.boxShadow === "string" &&
      focus.boxShadow !== "none" &&
      focus.boxShadow.includes("rgb"));
  assert.equal(ring, true, `focused input has no visible ring: ${JSON.stringify(focus)}`);
  const horizontal = await narrow.page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  assert.equal(horizontal, false, "narrow viewport must not scroll horizontally");
} finally {
  await narrow.close();
}

// 2. Wide viewport: short cards keep their compact layout (hint stays single-line).
const wide = await openBoard(root, { width: 900, height: 800 });
try {
  const short = await wide.page.evaluate(() => {
    const cards = [...document.querySelectorAll(".card")];
    const shortCard = cards.find((card) => !card.classList.contains("card--settings"));
    const hint = shortCard?.querySelector(".card__hint");
    if (!shortCard || !hint) return { missing: "short card or its hint" };
    const style = getComputedStyle(hint);
    return {
      missing: undefined,
      whiteSpace: style.whiteSpace,
      lines: Math.round(hint.getBoundingClientRect().height / parseFloat(style.lineHeight || "20")),
      sameRow:
        cards.length >= 2 &&
        Math.abs(cards[0].getBoundingClientRect().top - shortCard.getBoundingClientRect().top) < 2,
    };
  });
  assert.equal(short.missing, undefined, `short card must exist: ${short.missing}`);
  assert.equal(short.sameRow, true, "cards must remain side by side at a wide viewport");
  assert.ok(short.lines <= 1, `short card hint must stay single-line, got ${short.lines}`);
} finally {
  await wide.close();
}
console.log("T29 pass");
