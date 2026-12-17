# Coin — Agent Guidelines

`coin` is a plain-text accounting (PTA) system inspired by `ledger-cli`, designed around multi-file journals (`$COINDB`) and strict upfront commodity and account declarations.

## Dual-Project Architecture

This repository contains two distinct projects that are developed somewhat independently and coupled only through a narrow build and JSON data boundary:

1. **Main Go Project (`internal/*` & `cmd/*`)**
   - Module `github.com/mkobetic/coin` (Go 1.25): core accounting domain and helper packages under `internal/`:
     - `internal/coin/`: core accounting domain, parser, and journal engine (`package coin`)
     - `internal/assert/`: lightweight unit-test assertion helpers (`Equal`, `EqualStrings`, `NoError`, `True`, `False`, `NotNil`) used by `*_test.go`
     - `internal/check/` & `internal/check/warn/`: fatal CLI/parser assertions (`check.If`, `check.NoError` exit with status 1) and warning helpers
     - `internal/rex/`: thin `regexp` wrapper supporting composable regexes (`rex.MustCompile`) and named submatch maps (`Match`)
     - `internal/gnucash/`: GnuCash XML v2 parser/model used by `cmd/gc2coin`
   - CLI binaries under `cmd/`:
     - `cmd/coin`: primary CLI with subcommands `balance` (`bal`, `b`, default), `register` (`reg`, `r`), `accounts` (`acc`, `a`), `commodities` (`com`, `c`), `dump` (`d`), `format` (`fmt`, `f`), `modify` (`mod`, `m`), `tags`, `stats` (`s`), `test` (`t`), and `version` (`ver`, `v`)
     - `cmd/gc2coin`: GnuCash XML v2 importer
     - `cmd/ofx2coin`: OFX/QFX importer
     - `cmd/csv2coin`: CSV importer
     - `cmd/gen2coin`: sample journal generator
     - `cmd/coin2html`: single-file HTML viewer generator (Go wrapper that serializes journal data as JSON and embeds the built JS viewer)
2. **JS/TS Viewer Subproject (`cmd/coin2html/js/`)**
   - Standalone TypeScript + D3.js + `esbuild` single-page application that bundles `src/ui.ts` into `dist/app.js`.
   - Has its own dependencies (`package.json`), test suite (`node --test`), linter/formatter (`biome`), and local agent rules in [`cmd/coin2html/js/AGENTS.md`](cmd/coin2html/js/AGENTS.md).

### Boundary & Independent Development Guidelines

- **Go-only changes**: Work directly in `internal/*` and `cmd/*`. Do not modify or rebuild `cmd/coin2html/js/` unless the JSON data contract emitted by `cmd/coin2html/main.go` changes. Note that `go test ./...` requires `cmd/coin2html/js/dist/app.js` to exist for `//go:embed` in `cmd/coin2html`.
- **JS/TS-only changes**: Work inside `cmd/coin2html/js/` following [`cmd/coin2html/js/AGENTS.md`](cmd/coin2html/js/AGENTS.md). Run tests and linters directly via `npm --prefix cmd/coin2html/js` without rebuilding Go binaries during iteration.
- **Cross-boundary / Integration changes**:
  - The contract between `cmd/coin2html/main.go` and `cmd/coin2html/js/` consists of:
    1. One `<script type="application/json" data-encoding="gzip+base64" id="importedJournal">` element containing the `coin.Journal` JSON (`{ commodities, prices, accounts, transactions }`, identical to `coin dump`) serialized by Go and loaded via `loadJournal()` in `cmd/coin2html/js/src/ui.ts`.
    2. Static templates/styles (`cmd/coin2html/js/head.html`, `styles.css`, `body.html`) and the bundled JS file (`cmd/coin2html/js/dist/app.js`, produced by `npm --prefix cmd/coin2html/js run build` or `go generate ./cmd/coin2html`) embedded via `//go:embed` and assembled into the final HTML page by `cmd/coin2html/main.go`.
  - Follow [`.agents/skills/coin2html-bundle/SKILL.md`](.agents/skills/coin2html-bundle/SKILL.md) when updating the embedded bundle or regenerating `examples/yearly/viewer/index.html`.
  - When a task spans both Go and JS/TS, keep changes modular or delegate the `cmd/coin2html/js` work to a subagent scoped to `cmd/coin2html/js/`.

---

## Go Project Conventions & Domain Invariants

- **Minimal dependencies & static builds**: All Go builds and tests run with `CGO_ENABLED=0`. Avoid introducing new external Go dependencies unless explicitly requested; use the existing `assert` package in unit tests.
- **Fixed-point `Amount` arithmetic & formatting (`internal/coin/amount.go`)**:
  - `Amount` is implemented as `big.Int` paired with a `Commodity`.
  - Precision (decimal places) is strictly dictated by the `Commodity` (`commodity.Decimals`), never inferred from amount literals.
  - Computations truncate to the commodity's decimal places at every step.
  - `Amount` implements `fmt.Formatter`: `%f`/`%a` prints plain fixed-point numbers, `%d` prints with comma thousands separators (used by the `-ts` CLI flag), and `%#v` prints the internal rational representation. Input parsing (`AmountREX`) accepts optional comma thousands separators (e.g. `1,000.00 CAD`).
- **Strict upfront definitions & global journal state (`internal/coin/coin.go`, `account.go`, `commodity.go`)**:
  - Accounts and commodities are never inferred; `LoadAll()` loads `commodities.coin`, prices (`prices.coin` or `*.prices`), `accounts.coin`, and transaction `*.coin` files from `$COINDB`, then runs `ResolveAll()` (`ResolvePrices`, `ResolveAccounts`, `ResolveTransactions`).
  - Journal state lives in package-level globals (`Commodities`, `AccountsByName`, `Root`, `Unbalanced`, `Prices`, `Transactions`, `Tests`). Keep unit tests isolated from shared global state via `coin.Reset()` (or save/restore helpers).
  - Accounts are single-commodity. Account patterns support shortened paths and `::` wildcards (`ToRegex`, `MustFindAccount`).
  - Commodity names have strict character rules (no whitespace, no prefix symbols like `$10`) so quoting is never needed.
- **Source locations (`Location()`)**:
  - Top-level parsed journal entities (`Account`, `Commodity`, `Transaction`, `Price`, `Include`, `Test`) record their `file:line` origin via `Location()` to support editor navigation and diagnostics (`Posting` refers to `Transaction.Location()`). Preserve location tracking when modifying parsers or AST structs.
- **`cmd/coin` subcommand pattern (`cmd/coin/main.go`)**:
  - Subcommands register aliases in `init()` and implement the `command` interface (`newCommand`, `init`, `execute(io.Writer)`).
  - Keep `execute(io.Writer)` writing only to its `io.Writer` and keep `newCommand` returning a fresh struct with its own `flag.FlagSet` so `coin test` can invoke subcommands repeatedly against an already-loaded journal.

## Testing & CLI Fixture Tests (`tests/**/*.test`)

- **Prefer fixture tests over Go code tests whenever possible**: If behavior can be exercised via `coin` subcommands—including parsing & JSON serialization (`tests/cmd/dump/*.test` via `dump`/`d`), `.coin`/`-ledger` writing (`tests/cmd/fmt/*.test` via `fmt -c/-a/-p`), reporting (`bal`, `reg`, `acc`, `com`, `stats`, `tags`), or rewriting (`mod`)—write a `.test` fixture rather than imperative Go assertions. Reserve Go `*_test.go` unit tests for malformed-input/error/panic paths, in-memory edge cases, internal algorithms (e.g., `Commodity.Convert`, `Amount` math, `FindEqual`/`MergeDuplicate`), file-rewrite I/O, and importers/generators.
- End-to-end CLI tests live under `tests/cmd/<subcommand>/*.test` and are executed by both `go test ./cmd/coin` (`TestFixtures`) and `coin test` (`cmd/coin/test.go`).
- Each `.test` file is a valid `.coin` journal (and may `include` shared fixtures such as `tests/cmd/reg/basic.coin`) containing `test <subcommand> [args...]` ... `end test` blocks.
- **Auto-populating expected output**: If a `test ...` / `end test` block has an empty body, running `coin test <file>` writes the command's actual output into the `.test` file in place. Always review the resulting diff before committing.
- **Rebuild before running `make test-fixtures` or `make fixtures-ts`**: Both invoke `$(go env GOPATH)/bin/coin`, so run `make coin` first after Go changes.

## Commands (from Repository Root)

- **Run all test suites (Go + CLI fixtures + TypeScript, matching `.github/workflows/test.yaml`)**:
  ```sh
  make coin && make test
  ```
- **Run Go unit tests**:
  ```sh
  make test-go
  # or directly (once cmd/coin2html/js/dist/app.js exists):
  CGO_ENABLED=0 go test ./...
  ```
- **Run CLI fixture tests** (`tests/**/*.test`):
  ```sh
  make coin && make test-fixtures
  # or a single fixture file with per-test output:
  $(go env GOPATH)/bin/coin test -v tests/cmd/bal/basic.test
  ```
- **Run JS/TS tests & regenerate JS JSON fixtures**:
  ```sh
  make test-ts
  # regenerate cmd/coin2html/js/spec/fixtures/*.json from *.test and *.coin:
  make coin && make fixtures-ts
  ```
- **Build all binaries**:
  ```sh
  make build
  ```
- **Format & lint Go code**:
  ```sh
  make fmt
  make lint
  ```
- **Initial dev setup (JS deps + `golangci-lint`)**:
  ```sh
  make setup
  ```
- **PR summaries**: Write PR descriptions/summaries to `PR.md` at the repository root (listed in `.gitignore`).

