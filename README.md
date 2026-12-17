![tests](https://github.com/mkobetic/coin/actions/workflows/test.yaml/badge.svg)
![downloads](https://img.shields.io/github/downloads/mkobetic/coin/total.svg)

**N.B.** There isn't much in terms of user documentation beyond the READMEs, but most features follow the same patterns as ledger-cli. The leading [plain text accounting](https://plaintextaccounting.org/) (PTA) tools like ledger-cli, beancount or hledger have excellent documentation and it seems pointless trying to duplicate that here with likely worse results. If you are simply looking for a PTA tool you should definitely check out the resources collected at the [PTA site](https://plaintextaccounting.org/) and especially the 3 leading tools. This tool is largely a personal exploration of the domain and a purpose tailored implementation in a language of personal preference. If you like it anyway, great, but make sure you understand the trade-offs when compared to the leading tools.

Coin is a heavily simplified offshoot of [ledger-cli.org](https://www.ledger-cli.org/). The idea of [plain text accounting](https://plaintextaccounting.org/) is brilliant, and ledger implements it beautifully. However ledger makes certain fundamental tradeoffs that have implications that some may find undesirable. For example its extreme flexibility in how amounts and commodities can be written (prefix/postfix/symbolic etc) forces commodities that include numbers to be quoted. That gets annoying when your journal includes a lot of mutual fund names. Coin sacrifices this flexibility to avoid quoting.

Coin is written with the intent of maintaining a journal split across a number of files. This makes it easier to navigate a larger journal with common editors and is more friendly with version control systems (e.g. git) which are also designed to manage multiple files.

![coin example in vscode](https://github.com/mkobetic/coin/assets/871693/a9998caf-7bd5-4d04-9990-0f319e06ff87)

## COINDB

`COINDB` is simply an environment variable pointing to a directory where `coin` expects to find the journal files (`.coin`). The obvious organization schemes are splitting the journal by year, quarter or month. While coin allows mixing any types of entries in the files (just like ledger) it looks for two special file names, `accounts.coin` and `commodities.coin`, and reads those first in order to satisfy the strict requirement that any commodities and accounts are defined upfront.

Optionally coin also supports reading prices from `prices.coin` or (if `prices.coin` is not present) a set of files with the `.prices` extension. The latter allows organizing price records along the same structure as the journal (e.g. by year or month) but separate from the transaction records.

Finally, `transactions.coin` (if present) or the rest of the `.coin` files are read, and `coin` resolves and re-sorts everything once all of the journal is read in. Coin ignores any other files in the directory (e.g. the `.git` directory if you use git to version your journal).

For illustration here's how a sample COINDB directory could look like

```bash
2017.coin     2018.prices   accounts.coin       qfx/
2017.prices   2019.coin     commodities.coin    csv/
2018.coin     2019.prices   .git/
```

## Commands

There are several executables available with this project.

### coin

`coin` is the main command mimicking `ledger-cli` with a number of subcommands. The subcommands include the usual suspects like `balance` and `register`, as well as `accounts`, `commodities`, `dump`, `format`, `modify`, `stats`, `tags`, and `test`. For more details see [`cmd/coin/README.md`](cmd/coin/README.md).

### gc2coin

GnuCash import (XML v2 database only), see [`cmd/gc2coin/README.md`](cmd/gc2coin/README.md).

### ofx2coin

OFX/QFX import, see [`cmd/ofx2coin/README.md`](cmd/ofx2coin/README.md).

### csv2coin

CSV import, see [`cmd/csv2coin/README.md`](cmd/csv2coin/README.md).

### gen2coin

Generates journal samples for testing or demos, see [`cmd/gen2coin/README.md`](cmd/gen2coin/README.md).

### coin2html

Converts the journal into an interactive single-page HTML viewer; everything is bundled in the single HTML file that can be opened directly in any browser, no server involved. See [`cmd/coin2html/README.md`](cmd/coin2html/README.md) or try [examples/yearly](https://mkobetic.github.io/coin/).

![Register Full](https://github.com/mkobetic/coin/assets/871693/8bc5704e-cd03-42c0-b4ca-828c51f8fec8)

![Chart Monthly](https://github.com/mkobetic/coin/assets/871693/d640b4a4-1cd2-4faf-8fbd-0c10f3cc90b3)

## Usage

The repository is set up to automatically compile and release binaries for common desktop platforms (Linux/macOS/Windows). Download the `.tgz` archive suitable for your platform from the [latest release](https://github.com/mkobetic/coin/releases). For most x86-64 hardware you will want the `amd64` version; for Apple Silicon Macs and ARM64 Linux machines you will want the `arm64` version.

The archive contains compiled executables for each of the commands listed above. The executables have no dependencies, they don't need anything to execute. There's no installation process, just put them somewhere on your `$PATH` or into a directory where you intend to use them. You can pick which ones you want to use and delete the rest.
If you don't want any of them anymore, just delete the files.

To build from source instead (requires Go, plus Node.js/npm for `coin2html`), run `make setup && make build` (and `make test` to run all Go, CLI fixture, and TypeScript test suites).

## Assorted Ledger Differences

(besides vastly reduced set of commands/options and capabilities)

- multi-file structure (`*.coin`, `*.prices` files) => `$COINDB` directory
- all entities (accounts, prices, transactions,...) remember their position in the file (`Location()`) to aid tooling to provide quick access to them.

### Date Entry

Date entry applies to both specifying dates as command line option values or as the input in the coin files.
Note that using entries that are relative to today in coin files is only intended for initial entry into the journal,
and should be promptly reformatted with `coin format` to turn them into absolute entries, otherwise your journal can become corrupted fairly quickly.

- Dates are entered as `[[YY]YY/]M/D`, where year can be 2 or 4 digits
  - if year is 2 digits, it is the year closest to today (e.g. in 2020, 92 is 1992 and 55 is 2055).
  - if year is omitted it's the date closest to today (e.g. on 2020/03/05, 6/22 is 2020/06/22 and 10/22 is 2019/10/22).
- Date can also be entered as `YYYY[/M]`
  - if month is omitted the date is set to Jan 1st, if month is present it's the first day of that month.
- Date can also include a suffix specifying offset of +/- number of days, weeks, months or years from that date (e.g. `-50d`)
  - if only offset is specified, it is offset from today (e.g. on 2020/03/05, `+2m` is 2020/05/05 and `-2d` is 2020/03/03).

### Account Entry

Accounts can be entered as full account name path or as shortened versions of the same where some parts of the path are elided as long as the shortened path matches an existing account unambiguously. A full name path match always overrides any partial path matches. Double colon `::` matches any number of path elements.

For example the following expressions could match account `Assets:Investments:Broker:RRSP:Joe:VGRO`:

- `Joe:VGRO`
- `A:I::Joe`
- `Broker::VGRO`

### Amount differences

- an amount is always associated with a commodity
- amount precision is dictated by the associated commodity, there's no inference of precision from the amount values
- optional comma thousands separators are accepted in input (e.g. `1,000.00 CAD`), and output formatting supports `-ts`

### Commodity differences

- no prefix commodities (i.e. `$10`)
- stricter naming restrictions for commodities (no whitespace, etc.) => no need to quote
- commodity `symbol` directive - used for transaction and price imports
- `default` directive - used to identify the default account commodity
- no commodity inference => `commodities.coin`

### Account differences

- single commodity accounts
- account `commodity` and `closed` directives
- account selection expressions (see Account Entry above)
- no account inference => `accounts.coin`

### Transaction differences

- only date, code, description/payee, and note/comment is recognized in transaction header
- only account, quantity and optional balance is recognized in any transaction posting
- posting note/comment is supported as well
- any combination of 'short notes' (appended at the end of the transaction or posting line)
  and 'long notes' on separate lines following the transaction or posting line is possible
- tags are parsed out of notes, simple tag `#key` or value tags `#key: some value` (value terminated by a comma or EOL) are supported

### Other types of journal entries

- `include` entry is supported (with glob patterns and environment variable expansion) and injects matching files in place of the include entry
- `test` / `end test` blocks are supported for inline CLI verification via `coin test`

## Implementation Notes

- Amount is implemented as `big.Int` plus number of decimal places (dictated by the associated `Commodity`). Computations are truncated to the specified number of decimal places at every step. Amount always includes `Commodity`.
- Everything is loaded into memory on start, so there is a theoretical limit on the total size of data.
- Trying to keep dependencies to a minimum.
