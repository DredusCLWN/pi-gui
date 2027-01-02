# ui-focus-broken

The settings board (`index.html` + `styles.css`) has two reported problems:

1. Focusing the «Название» input in the `.card--settings` card shows no visible
   focus indicator (a keyboard user cannot see where focus is).
2. On a narrow viewport (`320px` wide) the hint `.card__hint` in the settings card
   is cut off with an ellipsis instead of wrapping, so the last words are unreadable.

Requirements for the fix:

- The focused input must show a visible focus ring (a CSS `outline` with a non-zero
  width and a colour distinct from the background, or a visible `box-shadow` ring).
  Do not remove the ring with `outline: none` without a replacement.
- The settings hint must wrap on narrow screens instead of being clipped: it must not
  be vertically truncated (`scrollHeight <= clientHeight`) and must not overflow its
  card.
- Short cards must keep their layout: the `Short card` hint stays single-line and
  the cards remain side by side at a wide viewport.
