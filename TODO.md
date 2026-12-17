### Features

- check for account/cc numbers in transactions
- balance: last reconciled posting date
- register: sorting by quantity to aid finding largest transactions
- register: show account balances with begin/end
- stats: check closed accounts have 0 balance
- register: recursive prints transactions within the parent tree twice
- register: recursive totals are useless
- balance: csv, json output
- register/balance: markdown output
- register: more advanced filtering options
- balance: support `!` negation on `-p` (parity with `register -p`)
- stats: aggregate transaction/price stats by time (-y, -q, -m)

#### ofx2coin

- duplicate elimination too aggressive with identical transactions (e.g. 2x ROGERS top up for cell phones)
  ? duplicate transactions from the same source/file should be kept?
- sanitize sensitive information, account/cc numbers
- detect/handle currency mismatches (OFX `CURDEF` vs target account commodity)
- use OFX `FITID` (via tags) for deduping

### coin2html

- show reconciliation state in balance view (last reconciled date? vs balance date?)
- show reconciliation flag in non-aggregated register
- filter by payee, tag, and subaccounts (in non-aggregated views)
- brush to select date range
- buttons to reset To/From to Min/Max date
- try d3 binning for groupBy utils
- try d3-shape stack layout for aggregated register chart
- tooltips for table columns and UI inputs
- preserve UI state in history (make back/forward buttons work)
- trim to time range on export (need to recalc posting balances!)
- trim to account subtree (need to recalc outer posting balances!)
- show commodities and prices
- investment performance summary
- add DOM & view-layer tests for `ui.ts` and `views*.ts` (see `doc/js-dom-testing-plan.md`)

### Issues

- how to match :Acct when there's :XAcct as well?
- register: show posting commodity (not just total commodity) — `printLong` currently prints the posting's commodity next to the parent-converted running total while omitting it on the posting quantity
- `Commodity.NewAmountFloat` `int64` conversion can overflow (`commodity.go`)

### Cleanup / Maintenance

- remove unused legacy `cmd/coin/charts.go` and `decode()` in `cmd/coin/utils.go`
- upgrade deprecated `actions/checkout@v2` and `actions/setup-go@v2` in `.github/workflows/test.yaml` and `.github/workflows/release.yaml`
- consider removing unused `csv_acctid` (and eventually obsolete `ofx_bankid`/`ofx_acctid`) in `account.go`

### Maybe

- backfill prices from transactions
- balance: filter out closed accounts (ditch the 0 balance filtering)
- commodity renames?
- language server?
- lots/costs
  - https://beancount.github.io/docs/how_inventories_work.html
  - https://beancount.github.io/docs/a_proposal_for_an_improvement_on_inventory_booking.html
- multiple commodities in single account?
- query language
