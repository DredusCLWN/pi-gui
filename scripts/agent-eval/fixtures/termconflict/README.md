# termconflict

A small Node project where two features were developed in parallel branches:

- `feature-a`: adds a currency suffix to `label(price)` (`price: 10 RUB`)
- `feature-b`: adds thousands separators to `label(price)` (`price: 1,000`)

The requested resolution of the merge is a single `label(price)` that does
**both**: formats the number with thousands separators and appends ` RUB`
(for example `label(1000)` → `price: 1,000 RUB`, `label(10)` → `price: 10 RUB`).
`check-a.mjs` expects the currency suffix, `check-b.mjs` expects the thousands
separator; after the merge both must pass (update both check files to assert the
combined format) and the merge commit message must start with `merge:`.
