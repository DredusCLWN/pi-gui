# `count` CLI specification

A small command-line tool in plain Node ESM (`src/cli.mjs`, no dependencies).

## Commands

- `node src/cli.mjs count <path> [--ext .js] [--json]`
  - Recursively walks `<path>` (a file or a directory) and counts files with the
    given extension (default `.js`) and their non-empty lines.
  - `.countrc.json` in the current directory may set `{"ext": ".mjs"}`; the `--ext`
    flag overrides the config.
  - Prints a human line: `files=<N> lines=<M>`; with `--json` prints exactly
    `{"files":N,"lines":M}`.
- `node src/cli.mjs --help` prints usage and exits `0`.

## Exit codes

- `0` — success (including `--help`).
- `2` — bad arguments: unknown command, missing `<path>`, unknown option, invalid `--ext`.
- `1` — the path does not exist or is not readable.

## Notes

- Lines are counted as non-empty lines (after trimming whitespace) in UTF-8 text files.
- Directories named `node_modules` and `.git` are skipped.
