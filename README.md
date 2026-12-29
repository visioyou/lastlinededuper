# lastlinededuper

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/visioyou/lastlinededuper/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/leaderboard)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/visioyou/lastlinededuper/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

Keeps one copy of each distinct line from the input — the copy at its
last occurrence — in order of that last appearance. Comparison is
byte-exact: only LF separates lines, so trailing spaces or tabs, case,
leading zeros, BOMs, and composed vs. decomposed accents all make lines
different.

The strategy adapts to the input, estimated from a sample of the file
head. Short lines are handled by a single backwards byte scan with a
custom open-addressing hash table over typed arrays (no string is built
for a short line; hash matches are always verified byte for byte), with
a `Set` fallback for occasional long lines. Long-line inputs are decoded
as latin1 — one char per byte, so string equality is byte equality —
split on LF, and walked backwards with a `Set`. The hash table and the
kept-line arrays grow if the sample underestimated the input, so an
unrepresentative file head cannot break correctness.

## Run

Requires Node 22. No dependencies, built-in modules only.

```sh
node main.ts
```

Reads the single `<id>.in` file in `/input` and writes the deduplicated
lines to `/output/<id>.out`, each line terminated by LF.
