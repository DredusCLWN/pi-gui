# Fraction library specification

A tiny exact rational number library in plain ESM JavaScript (no dependencies).

A fraction is represented as a plain object `{ n, d }` with integer numerator `n`
and positive integer denominator `d`, always reduced to lowest terms with
`d > 0`. Zero is `{ n: 0, d: 1 }`.

## API (all exported from `src/index.js`)

- `parseFraction(text: string): { n: number, d: number }`
  - Accepts `"3/4"`, `"-2/5"`, `"7"` (integer), `"0"`, surrounding whitespace.
  - Throws `Error` for empty input, non-numeric text, or a zero denominator.
- `add(a, b)`, `sub(a, b)`, `mul(a, b)`, `div(a, b)` → fraction in lowest terms.
  - `div` by a zero fraction throws `Error`.
  - Inputs are plain `{ n, d }` objects (as returned by `parseFraction`).
- `compare(a, b): -1 | 0 | 1` — exact comparison without floating point.
- `toString(f): string` — `"3/4"` for non-integers, `"2"` for integers (no `/1`).

## Notes

- Denominator is never zero and never negative in a returned fraction.
- `-2/4` reduces to `-1/2`; `6/3` becomes `{ n: 2, d: 1 }`.
- Keep the implementation dependency-free and synchronous.
