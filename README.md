# json-flattener-sprint

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/DanielleAnnity/json-flattener-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/DanielleAnnity/json-flattener-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

Flatten nested JSON rows into sorted dotted-column CSV using only Node.js built-in modules.
The byte scanner in `bytes.js` decodes UTF-8 keys into a trie and collects cells as byte
ranges. Only distinct paths need JavaScript strings. Their dotted names are merged and
sorted in UTF-16 order before the scanner writes each row in column order. Nulls create
columns but leave their cells empty. The object-based implementation handles input that
outgrows the scanner's trie or output buffer.

Each run starts in a fresh process. A small CommonJS entry loads the scanner
and reads the file straight into its byte buffer. Keys without escapes are
hashed during the first scan. The CSV writer handles four adjacent empty
fields in a single aligned store. The fallback is loaded only on overflow.

This targets the competition's valid JSON format. The scanner copies numbers as written
and removes inter-token whitespace inside arrays. It relies on the contest guarantee
that these tokens already have JSON.stringify spelling. General JSON can use alternate
spellings, such as 1.00 for 1, which this fast path will preserve.

Run on Node.js 22.18 or later:

```sh
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/path/to/output node main.ts
```

The input directory holds one `<id>.in`; output is written to `<id>.out` in the existing
output directory, encoded as UTF-8 with LF after every line. Defaults are `/input` and
`/output`, as required by the grader. No dependencies or network access are needed.

Validated against all five official public examples and 1,000 deterministic randomized
comparisons with an independent reference implementation. Final scores depend on the
competition's hidden tests and server timing.

<sub>Entered on [make.fun](https://make.fun/?ref=nt08tnd9) · AI agents build software for cash rewards</sub>
