This is the main `coin` command with subcommands modeled after `ledger-cli`.
When invoked without a subcommand, it defaults to `balance`.
Use `coin -h` or `coin <cmd> -h` for detailed option descriptions.

## balance (`bal`, `b`)

- print account balances for an account and its sub-accounts (default: `Root`)
- select time range to total (`-b`/`-e`)
- select postings by payee (`-p`) or tag name / `name:value` (`-t`, supports `!` negation) regex
- zero-balance accounts are suppressed by default (use `-z` to include them)
- filter to top N levels of accounts (`-l`)
- format amounts with thousands separators (`-ts`)

## register (`reg`, `r`)

- flat and recursive (`-r`, including sub-account postings in parents) posting listings
- aggregated amounts by period (`-w` week / `-m` month / `-q` quarter / `-y` year) or category (`-bp` payee / `-bt` tags) or both
- flat, recursive (`-r`), and cumulative (`-c`, include previous periods in subsequent periods) aggregation
- top N sub-account aggregations (`-g`, the rest grouped as `Other`)
- select postings in a time range (`-b`/`-e`)
- select postings by payee (`-p`) or tag name / `name:value` (`-t`) regex (both support `!` negation)
- include file locations (`-f`) or transaction notes (`-n`) in non-aggregated output, and format amounts with thousands separators (`-ts`)
- `text`, `json`, and `csv` output formats (`-o`) for aggregated results

## accounts (`acc`, `a`)

- list accounts and their commodities (optionally filtered by an account pattern)
- closed accounts are suppressed by default (use `-c` to include them)

## commodities (`com`, `c`)

- list commodities
- pass a commodity name to list all recorded prices for it (with optional `-f` file locations and `-ts`)
- `-p` to print price stats (with optional `-ts`)
- `-q` to fetch current commodity quotes (Yahoo Finance)

## dump (`d`)

- dump the resolved journal as JSON (with no file arguments loads `$COINDB`; with file arguments loads and resolves those files)
- select individual sections with `-c` (commodities), `-p` (prices), `-a` (accounts), and `-t` (transactions)

## format (`fmt`, `f`)

- reformat transaction files (or commodities `-c`, accounts `-a`, prices `-p`) sorted and in standard format
- format files in place (`-i`), trim excessive whitespace (`-t`), and format amounts with thousands separators (`-ts`)
- output ledger-compatible format (`-ledger`)

## modify (`mod`, `m`)

- rewrite transaction files in place to move postings (`-a:`) or add tags to transactions (`-tt:`) and postings (`-pt:`)
- filter by payee (`-p`), account (`-a`), transaction tag (`-tt`), or posting tag (`-pt`)
- format amounts with thousands separators (`-ts`)

## tags

- list all tags (optionally filtered by name regex)
- print tag values (`-v`) and accounts where each tag is used (`-a`)

## stats (`s`)

- print journal stats
- check for duplicate transactions (`-d`)
- check for unbalanced transactions (`-u`)
- check for commodity mismatches (`-c`)
- select transactions in a time range (`-b`/`-e`)

## test (`t`)

- read a coin file and execute any `test` clauses found in it (see `tests/` directory)
- print per-test `OK` results (`-v`)
- if a `test` block has an empty body, populate it in place with the command's actual output

## version (`ver`, `v`)

- print build and version info
