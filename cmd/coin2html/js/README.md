This is a TypeScript project powering the `coin2html` single page viewer.

The overarching goal is to have everything packaged in a single HTML file: the data, the style sheet, the code, everything. It needs to run in the browser without being backed by any server infrastructure—just open the HTML file and that's it.

For the longest time I tried to avoid using a JS builder, just piecing the final HTML file together from the various bits here. However the un-modularized TypeScript code was difficult to test. I had hopes for ES module support in the browser, but it turns out that inlined modules are useless, cannot be imported (without resorting to some ugly hacks), so eventually I adopted a lightweight bundler (`esbuild`) for the TypeScript code while keeping HTML assembly on the Go side (`cmd/coin2html/main.go`).

D3 is the main workhorse of the app; it builds all the visual elements beyond the bare bones DOM skeleton defined in `body.html`. That includes not just the charts but the HTML tables as well. I'd like to stick with D3 as much as possible to keep dependencies to a minimum. I might be tempted to switch to Observable/Plot to reduce the amount of code given that at least some of the charts are pretty standard stock, we'll see, at the moment I'm having too much fun with D3.

## Project structure

The main pieces are:

- `head.html` - defines the static HTML head skeleton
- `body.html` - lays out the basic/static page structure
- `styles.css` - minimal styling for the page elements
- `src/` - contains all the TypeScript modules (entrypoint `src/ui.ts`)

`npm run build` type-checks the code with `tsc --noEmit` and bundles `src/ui.ts` with `esbuild` into `dist/app.js` (use `npm run build:dev` for an unminified bundle with inline sourcemaps). `coin2html` embeds `head.html`, `styles.css`, `body.html`, and `dist/app.js` via `//go:embed` and combines them with the journal JSON data to produce the final self-contained HTML page.

## Testing

Tests use Node's built-in test runner (`node:test`) bundled on the fly via `esbuild`. Use `npm test` to run the test suite, `npm run test:coverage` to report coverage, and `npm run lint` to run Biome and `tsc --noEmit`.

## Data Format

The journal data can come from any source (such as `coin dump` or `coin2html`) as long as it conforms to the `Journal` JSON specification below and is placed inside a single `<script>` element (plain JSON, or gzip+base64 when `data-encoding="gzip+base64"` is set):

```html
<script type="application/json" id="importedJournal">
{
  "commodities": { ... },
  "prices": [ ... ],
  "accounts": { ... },
  "transactions": [ ... ]
}
</script>
```

### `commodities`

A JSON object with a property for each commodity, where the property key is the ID of the commodity and the value is its definition.
`location`, `code`, `symbol`, and `nomarket` are optional.

Example:

```json
{
  "CAD": {
    "decimals": 2,
    "id": "CAD",
    "location": "examples/yearly/commodities.coin:1",
    "name": ""
  }
}
```

### `prices`

An optional JSON array where each element represents an individual price entry. If the journal uses multiple commodities, there should be at least a single price point for each non-default commodity so conversions can work.
`currency` (emitted by `coin dump`, parsed from `value` by the viewer) and `location` are optional.

Example:

```json
{
  "commodity": "USD",
  "currency": "CAD",
  "location": "examples/yearly/prices.coin:116",
  "time": "2008/11/26",
  "value": "1.23 CAD"
}
```

### `accounts`

A JSON object with a property for each account, where the property key is the full name of the account and the value is its definition.
Parent accounts must be listed before child accounts. For top-level accounts (e.g. `Assets`, `Income`, ...), `parent` may be omitted or set to `"Root"` (as emitted by `coin dump`; `"Root"` is ignored on load).
`description`, `closed`, `code`, and `location` are optional.

Example:

```json
{
  "Assets:Bank:Checking": {
    "commodity": "CAD",
    "fullName": "Assets:Bank:Checking",
    "location": "examples/yearly/accounts.coin:10",
    "name": "Checking",
    "parent": "Assets:Bank"
  }
}
```

### `transactions`

An optional JSON array where each element represents an individual transaction.
`code`, `notes`, `tags`, `location`, and `balance_asserted` are optional.

Example:

```json
{
  "description": "Costco",
  "location": "examples/yearly/2010.coin:1",
  "posted": "2010/01/01",
  "notes": ["lots of good stuff #key:value"],
  "tags": {
    "key": "value"
  },
  "postings": [
    {
      "account": "Expenses:Groceries",
      "balance": "764.00 CAD",
      "balance_asserted": false,
      "quantity": "764.00 CAD",
      "notes": ["lots of good stuff #key:value"],
      "tags": {
        "key": "value"
      }
    },
    {
      "account": "Assets:Bank:Checking",
      "balance": "-764.00 CAD",
      "balance_asserted": false,
      "quantity": "-764.00 CAD"
    }
  ]
}
```
