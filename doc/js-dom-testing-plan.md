# Follow-Up Plan: DOM & View Layer Testing (`cmd/coin2html/js`)

## Scope & Constraints

Bring the remaining 6 view/UI files (~1,213 LOC, 57% of `cmd/coin2html/js/src/`) under automated test coverage in `node:test`:

- [`cmd/coin2html/js/src/ui.ts`](../cmd/coin2html/js/src/ui.ts)
- [`cmd/coin2html/js/src/views.ts`](../cmd/coin2html/js/src/views.ts)
- [`cmd/coin2html/js/src/viewsBalances.ts`](../cmd/coin2html/js/src/viewsBalances.ts)
- [`cmd/coin2html/js/src/viewsBalancesChart.ts`](../cmd/coin2html/js/src/viewsBalancesChart.ts)
- [`cmd/coin2html/js/src/viewsRegister.ts`](../cmd/coin2html/js/src/viewsRegister.ts)
- [`cmd/coin2html/js/src/viewsAggregatedRegisterChart.ts`](../cmd/coin2html/js/src/viewsAggregatedRegisterChart.ts)

**Hard constraints** (per [`cmd/coin2html/js/AGENTS.md`](../cmd/coin2html/js/AGENTS.md)):
- Zero new runtime dependencies; `dist/app.js` stays a single self-contained minified IIFE with identical runtime behavior and bundle size.
- Virtual DOM library lives strictly in `devDependencies` and runs fast (< 500ms) inside `npm test` / CI with no headless browser requirement.

---

## Phase 1: Minimal Testability Seams in `src/`

1. **Make `ui.ts` safely importable** ([`cmd/coin2html/js/src/ui.ts`](../cmd/coin2html/js/src/ui.ts))
   - Export `initializeUI()` (and `getImportedData()` if useful).
   - Guard top-level execution so importing `ui.ts` in Node tests does not auto-run before a test mounts the DOM:
     ```ts
     if (typeof document !== "undefined" && document.getElementById("importedJournal")) {
       initializeUI();
     }
     ```
   - `esbuild src/ui.ts --bundle ...` continues to work unchanged with no extra entrypoint file needed.

2. **Optional pure view-model extraction (only where it simplifies assertions)**
   - Keep D3 rendering intact; optionally extract small, side-effect-free helpers if chart layout math needs precise numeric assertions:
     - Stacked bar layout (`offset`, `width`, `max`) in [`viewsAggregatedRegisterChart.ts`](../cmd/coin2html/js/src/viewsAggregatedRegisterChart.ts).
     - Treemap hierarchy & node value computation in [`viewsBalancesChart.ts`](../cmd/coin2html/js/src/viewsBalancesChart.ts).

---

## Phase 2: Virtual DOM Test Harness (`spec/domSetup.ts`)

1. **Install virtual DOM devDependency**
   - Add `happy-dom` (lightweight, fast, good SVG/DOM support) as a `devDependency` in [`cmd/coin2html/js/package.json`](../cmd/coin2html/js/package.json).
     - *(Alternative: `jsdom` if any D3 SVG method behaves differently in `happy-dom`—verify `d3-selection`, `d3-axis`, and `<clipPath>`/`<use>` during setup.)*

2. **Create `cmd/coin2html/js/spec/domSetup.ts`**
   - Read the actual [`cmd/coin2html/js/body.html`](../cmd/coin2html/js/body.html) at test time so DOM specs also validate every CSS selector constant in `views.ts` against the real HTML template.
   - Provide `setupDOM(options?: { fixture?: string; encoded?: boolean; width?: number })`:
     - Instantiates a fresh `Window` / `Document`, injects `body.html`, and optionally injects `<script type="application/json" id="importedJournal">` (plain JSON or `gzip+base64`).
     - Assigns globals (`window`, `document`, `Element`, `HTMLElement`, `SVGElement`, `Event`, `MouseEvent`) needed by `d3-selection`.
     - Stubs layout dimensions (`clientWidth` on `#main section#view`, `width.baseVal.value` on `<svg>`) so chart sizing logic is deterministic in a headless DOM.
     - Calls `resetJournal()` and `resetState()`.
   - Provide `teardownDOM()` for `afterEach` cleanup (closing the virtual `Window` and restoring globals).

---

## Phase 3: View & UI Test Suites

Seed all tests from existing checked-in `.json` fixtures (`basic`, `multicurrency`, `accounts`) via `setupDOM({ fixture })` rather than hand-crafting JSON.

1. **`spec/ui.spec.ts` — App Bootstrap & Global Controls**
   - `initializeUI()` loads plain JSON and `gzip+base64` `#importedJournal` payloads, populates `#sidebar select#root` options, selects `Assets` (or falls back to `Roots[0]` when `Assets` is absent), and renders the default view.
   - Missing `#importedJournal` element rejects cleanly with descriptive error.
   - Date inputs (`#start`, `#end`) initialize to `MinDate`/`MaxDate` with valid `min`/`max` bounds (Jan 1 / Jan 1 of next year); firing `change` updates `State.StartDate`/`State.EndDate`, recalculates aggregation, and re-renders.
   - Root account `<select>` `change` updates `State.SelectedAccount` and rebuilds account list & view selector.
   - `#closedAccounts` checkbox `change` toggles `State.ShowClosedAccounts` and updates visible accounts.

2. **`spec/views.spec.ts` — Shared Controls, Navigation & Details Modal**
   - `addViewSelect`: shows full 4-view list for `Assets`/`Liabilities`/`Income`/`Expenses` and 2-view list (`Balances`, `Register`) for `Equity`/`Unbalanced`; switching from a chart view to `Equity` falls back to `Balances`.
   - `updateAccount`: renders breadcrumb `span.account > a` chain and commodity suffix; clicking an ancestor above `AccountListRoot` refreshes the sidebar list (`updateAccounts`), while clicking a descendant updates only the main view.
   - `addAccountList`: single click selects account; double click re-roots `AccountListRoot` to that account.
   - Control builders (`addIncludeSubAccountsInput`, `addIncludeNotesInput`, `addShowLocationInput`, `addSubAccountMaxInput`, `addBalanceDepthInput`, `addAggregateInput`, `addAggregationStyleInput`, `addExcludedSubAccountsSpan`):
     - Every `<label>` has a matching `for` attribute equal to its control's `id`.
     - Firing `change` updates `State.View.*` and triggers re-render.
     - `addAggregateInput({ includeNone: false })` switches `State.View.Aggregate` away from `"None"` and auto-selects an interval for the time range.
     - Clicking an excluded subaccount chip removes it from `State.View.ExcludeSubAccounts` and re-renders.
   - `showDetails`: populates `div#details`, removes `hidden`, renders top-20 postings with locations (with or without subaccounts), and clicking `X` sets `hidden`.

3. **`spec/viewsBalances.spec.ts` — Balance Table**
   - Renders `Balance`, `Total`, `Account` headers, alternating `.even` rows, `.amount` cells, and relative account names.
   - Respects `State.View.BalanceDepth` (changing `#balanceDepth` filters deeper accounts).
   - Respects `State.ShowClosedAccounts` and `State.EndDate`.

4. **`spec/viewsRegister.spec.ts` — Register Views (All 4 Modes)**
   - **Full register** (`Aggregate = "None"`, `ShowSubAccounts = false`): columns (`Date`, `Description`, `Account`, `Amount`, `Balance`, `Cum.Total`), optional `Location` column, `ShowNotes` interleaved rows with `rowspan="2"` and correct `colspan` (5 without location, 6 with location).
   - **Full register with subaccounts** (`ShowSubAccounts = true`): includes `SubAccount` column, respects `ExcludeSubAccounts`, date range, notes, and location.
   - **Aggregated register** (`Aggregate != "None"`, `ShowSubAccounts = false`): `Flows` vs `Balances` values, `Cum.Total` column when `aggregatedTotal: true` (Expenses/Income), trims postings to date range, clicking a cell opens `showDetails`.
   - **Aggregated register with subaccounts** (`ShowSubAccounts = true`): columns for top subaccounts + `Other` + `Total` + optional `Cum.Total` (verifying `Cum.Total` equals cumulative `g.total`, not period `balanceOrSum`), clicking a subaccount header adds it to `ExcludeSubAccounts`, clicking a cell opens `showDetails(..., true)`.

5. **`spec/viewsCharts.spec.ts` — D3 SVG Charts**
   - **`viewBalancesChart`**:
     - Renders `<svg id="chart">`, nested depth `<g>` layers limited by `BalanceDepth`, unique `node-*`/`clip-*` IDs with matching `<use xlink:href>` and `clip-path`.
     - `negated: true` (Income/Liabilities) yields positive treemap areas for negative balances; non-positive values clamp to 0.
     - Tooltips (`<title>`) include `[ balance ]` only when a parent has both children and a non-zero own balance.
     - Wide vs narrow box `<tspan>` attributes (`dx`/`y` vs `x`/`dy`).
     - Clicking a `<rect>` or `<text>` drills down (`State.SelectedAccount` updated).
   - **`viewAggregatedRegisterChart`**:
     - Forces non-`"None"` aggregation, renders `.layer` groups, stacked `<rect>` bars (`x`, `width`, `y`, `height`), x/y axes, and `.legend` entries.
     - Verifies `Flows` vs `Balances`, `negated: true`, and legend click adding to `ExcludeSubAccounts`.
     - Verifies bar click opens `showDetails` (`withSubaccounts = !d.account`).
     - Verifies empty date range / account with zero postings renders cleanly without `NaN` or `Infinity` attributes.

---

## Phase 4: Verification

1. Run full JS test suite + coverage and confirm all 9 `src/*.ts` files appear in the coverage report with high line/branch coverage (~85%+):
   ```sh
   npm --prefix cmd/coin2html/js run test:coverage
   ```
2. Verify Biome lint and TypeScript strict typecheck pass:
   ```sh
   npm --prefix cmd/coin2html/js run lint
   ```
3. Verify production bundle builds cleanly and `happy-dom` is not bundled into `dist/app.js`:
   ```sh
   npm --prefix cmd/coin2html/js run build
   ```
4. *(Optional future step)* If real browser layout/CSS regression testing is ever wanted beyond virtual DOM, add an opt-in Playwright smoke test against `examples/yearly/viewer/index.html` loaded via `file://`—kept separate from default `npm test` to keep CI fast.
