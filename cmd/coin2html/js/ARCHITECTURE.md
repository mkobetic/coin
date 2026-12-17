# Viewer Architecture (`cmd/coin2html/js`)

This document describes the architecture of the interactive HTML journal viewer embedded by `coin2html`: its design goals, custom lightweight view framework, centralized state management, region-based invalidation, and key interaction flows.

---

## 1. Goals & Constraints

- **Single-file, serverless delivery**: `esbuild` bundles `src/ui.ts` into a single minified IIFE (`dist/app.js`). `cmd/coin2html/main.go` embeds `head.html`, `styles.css`, `body.html`, `dist/app.js`, and a gzip+base64 `<script id="importedJournal">` JSON payload into one self-contained HTML file that runs directly from `file://` or static hosting with zero backend or external network requests.
- **Minimal dependencies**: No UI framework (React/Vue/etc.). The only runtime dependencies are selective D3 submodules (`d3-array`, `d3-axis`, `d3-hierarchy`, `d3-scale`, `d3-scale-chromatic`, `d3-selection`, `d3-time`), keeping `dist/app.js` around ~100 KB minified.
- **Strict domain/UI separation**: Accounting models and aggregation queries are pure TypeScript with zero DOM or UI-state imports.
- **Fast, browser-free testability**: Business logic, state transitions, URL hash encoding, date-range stepping, theme resolution, and all four view models (`prepare*`) run directly in `node:test` (~180 ms total) with no headless browser.

---

## 2. Layered Module Architecture

Modules follow a strict top-down dependency flow (no cycles between domain, state, views, and shell):

```mermaid
flowchart TD
  subgraph Domain["Domain & Queries (pure TS)"]
    commodity["commodity.ts"]
    account["account.ts"]
    utils["utils.ts"]
  end

  subgraph State["State & Policies (pure TS + thin browser IO)"]
    state["state.ts"]
    dateRange["dateRange.ts"]
    theme["theme.ts"]
    hashState["hashState.ts"]
  end

  subgraph Views["View Framework & Renderers (D3 + native HTML/SVG)"]
    controls["controls.ts"]
    viewTypes["viewTypes.ts"]
    vBal["viewsBalances.ts"]
    vBalChart["viewsBalancesChart.ts"]
    vReg["viewsRegister.ts"]
    vAggChart["viewsAggregatedRegisterChart.ts"]
    details["details.ts"]
    registry["viewRegistry.ts"]
  end

  subgraph Shell["Entrypoint & Shell Coordinator"]
    ui["ui.ts"]
  end

  account --> commodity
  account --> utils
  state --> utils
  hashState --> utils
  dateRange --> utils

  viewTypes --> controls
  viewTypes --> utils
  vBal --> controls
  vBal --> viewTypes
  vBalChart --> controls
  vBalChart --> theme
  vBalChart --> viewTypes
  vReg --> controls
  vReg --> viewTypes
  vAggChart --> controls
  vAggChart --> theme
  vAggChart --> viewTypes
  details --> vReg
  registry --> vBal
  registry --> vBalChart
  registry --> vReg
  registry --> vAggChart

  ui --> account
  ui --> controls
  ui --> dateRange
  ui --> details
  ui --> hashState
  ui --> state
  ui --> theme
  ui --> utils
  ui --> registry
```

### Module Responsibilities

| Module | Responsibility |
| --- | --- |
| [`src/commodity.ts`](src/commodity.ts) | `Commodity`, `Amount` (integer-scaled by `commodity.decimals`), `Price`, weekly BFS price-conversion graphs. |
| [`src/account.ts`](src/account.ts) | `Account`, `Transaction`, `Posting` models, JSON journal loader, explicit-option tree/posting/balance queries (`AccountFilterOptions`). |
| [`src/utils.ts`](src/utils.ts) | Date parsing/formatting, `gzip+base64` decoding, `Aggregation` intervals, `AggregationStyle`, `groupBy`, `groupByWithSubAccounts`, `topN`, `filterAccounts`, `shortenAccountName`. |
| [`src/state.ts`](src/state.ts) | Pure `AppState`, `createStore()`, action transitions, cross-field invariants, and `UIRegion` invalidation. |
| [`src/dateRange.ts`](src/dateRange.ts) | Pure date-range presets (`All`, `Last NY`, individual years, `Custom`) and calendar-aware `‹`/`›` stepping. |
| [`src/theme.ts`](src/theme.ts) | Light/dark theme resolution (`localStorage` → `prefers-color-scheme`), toggle button sync, and system-change listener. |
| [`src/hashState.ts`](src/hashState.ts) | Pure `encodeHash`/`decodeHash`/`stateToHash`/`resolveHashNavigation` for bookmarkable views and browser Back/Forward. |
| [`src/controls.ts`](src/controls.ts) | Declarative `ControlSpec` toolbar renderer (`syncViewControls`), `createDataTable`, `renderEmptyState`, `onActivateKey`, `parsePositiveInt`. |
| [`src/viewTypes.ts`](src/viewTypes.ts) | `ViewDefinition<TModel>` interface, `ViewCategoryOptions`, and shared toolbar control factories. |
| [`src/viewRegistry.ts`](src/viewRegistry.ts) | Category-to-view binding (`Views`, `DefaultViews`), `configureView()` type erasure, `resolveActiveView()`, and `RegistryViewPolicy`. |
| [`src/details.ts`](src/details.ts) | Native `<dialog id="details">` modal displaying top-20 postings for a clicked aggregated cell or bar segment. |
| [`src/viewsBalances.ts`](src/viewsBalances.ts) | `Balances` tabular view model (`prepareBalancesModel`) + clickable-row D3 renderer. |
| [`src/viewsBalancesChart.ts`](src/viewsBalancesChart.ts) | `Balances - Chart` stratified treemap model + D3 SVG renderer + in-place `onThemeChange`. |
| [`src/viewsRegister.ts`](src/viewsRegister.ts) | `Register` 4-mode view model (`full`, `full+subaccounts`, `aggregated`, `aggregated+subaccounts`) + unified column-driven table renderer (shared with `details.ts`). |
| [`src/viewsAggregatedRegisterChart.ts`](src/viewsAggregatedRegisterChart.ts) | `Aggregated Register - Chart` stacked horizontal bar model + D3 SVG renderer + luminance-aware `onThemeChange`. |
| [`src/ui.ts`](src/ui.ts) | App bootstrap (`initializeUI`), static shell event wiring, region-driven render coordinator, `ResizeObserver`, and `hashchange` sync. |

---

## 3. Custom View Framework

Rather than pulling in a virtual-DOM library, the viewer uses a minimal declarative contract built directly on TypeScript interfaces and D3 selections.

### `ViewDefinition<TModel>` Lifecycle ([`src/viewTypes.ts`](src/viewTypes.ts))

Every view implements four distinct hooks:

```ts
export interface ViewDefinition<TModel = unknown> {
  id: string;
  label: string;
  requireAggregation?: boolean;
  resizable?: boolean;
  controls(state: Readonly<AppState>, actions: ViewActions): ControlSpec[];
  prepare(state: Readonly<AppState>, opts: ViewCategoryOptions): TModel;
  render(container: HTMLElement, model: TModel, actions: ViewActions): void;
  onThemeChange?(container: HTMLElement, theme: Theme): void;
}
```

1. **`controls(state, actions)`** returns a declarative array of `ControlSpec` descriptors (`checkbox`, `number`, `select`, `chips`) for the `#viewControls` toolbar.
2. **`prepare(state, opts)`** performs all accounting queries, conversions, filtering, grouping, and layout math, returning a plain, immutable `TModel` with zero DOM access. This is what unit tests in `spec/views*.spec.ts` exercise directly.
3. **`render(container, model, actions)`** mounts the prepared model into `#viewBody` using D3 (or renders `.empty-state` if the model has no data) and forwards user gestures through `actions`.
4. **`onThemeChange(container, theme)`** *(optional)* repaints theme-dependent SVG attributes in place (via `data-depth` on treemap `<rect>`s and `data-series-index` on stacked bar layers/legend) without re-running `prepare()`.

### Category Configuration & Type Erasure ([`src/viewRegistry.ts`](src/viewRegistry.ts))

Different top-level account categories share the same view implementations with different category options (e.g. `Income` uses `{ negated: true, aggregatedTotal: true }`; `Equity` and `Unbalanced` expose only `Balances` and `Register`; unknown custom roots fall back to `DefaultViews`).

`configureView(view, options)` binds a strongly typed `ViewDefinition<TModel>` and its `ViewCategoryOptions` into a uniform `RegisteredView` object (`render(container, state, actions)` calls `prepare` → `render` internally). This avoids `any` while letting `Views` hold views with distinct `TModel` shapes.

`RegistryViewPolicy` derives `availableViews(rootName)` and `requiresAggregation(viewId)` directly from the registered views and is injected into `createStore(RegistryViewPolicy)` so `state.ts` enforces view invariants without importing any view modules.

### Focus-Preserving Persistent Toolbar ([`src/controls.ts`](src/controls.ts))

The DOM splits `<section id="viewContent">` into two siblings:
- `#viewControls` (`role="toolbar"`) — view-specific options
- `#viewBody` — the active table or SVG chart

`syncViewControls(container, specs)` computes a structural signature (`kind:id[:options]`) and caches it on `container.dataset.controlsKey`:
- **Signature changed** (e.g., switching views, or toggling `Aggregate` between `"None"` and `"Monthly"`): rebuilds the toolbar DOM cleanly.
- **Signature unchanged** (e.g., editing `Depth` or `SubAccount Max`, toggling `Show Notes`, or adding/removing excluded subaccount chips): updates existing DOM inputs and chip buttons **in place** while swapping the latest `ControlSpec` callbacks in a `WeakMap` (`activeSpecs`).

Because the focused `<input>` is never removed from the DOM on value change, keyboard focus is preserved continuously while interacting with toolbar controls.

---

## 4. State Management & Invariants ([`src/state.ts`](src/state.ts))

All UI state lives in a single `AppStore` created via `createStore(policy)`. Views receive `Readonly<AppState>` and a narrow `ViewActions` callback surface—no view mutates state directly.

### State Shape

- **Navigation & global filters**: `SelectedAccount`, `AccountListRoot`, `SelectedView`, `StartDate`, `EndDate`, `ShowClosedAccounts`
- **View options (`state.View`)**: `ShowSubAccounts`, `ExcludeSubAccounts`, `ShowNotes`, `ShowLocation`, `Aggregate`, `AggregatedSubAccountMax`, `AggregationStyle`, `BalanceDepth`
- **Modal overlay**: `Details: { group: PostingGroup; withSubaccounts: boolean } | null`

### Invariants Enforced in Actions (Never During Render)

1. **Valid view per root**: Switching roots or navigating across categories validates `SelectedView` against `policy.availableViews(rootName)`, falling back to the first available view (`Balances`).
2. **Aggregation requirement**: Selecting a view with `requireAggregation: true` (`Aggregated Register - Chart`) or attempting to set `Aggregate: "None"` while on one coerces `Aggregate` via `aggregationForTimeRange(StartDate, EndDate)`.
3. **Adaptive bucket sizing**: `setDateRange()` and `applyNavigation()` automatically adjust non-`"None"` aggregation intervals (`< 180d` → Weekly, `< 540d` → Monthly, `< 5y` → Quarterly, else Yearly) while preserving `"None"`.
4. **Numeric bounds**: `setViewOption()` clamps `BalanceDepth` and `AggregatedSubAccountMax` to integers `>= 1`.
5. **Clean overlay & exclusions**: Navigation and filter actions clear `Details = null`; changing `SelectedAccount` clears `ExcludeSubAccounts = []`.
6. **Sidebar rooting**: `init()` anchors `AccountListRoot` to the root category so deep links (e.g. `#account=Expenses:Food`) still display sibling accounts. `selectAccount()` only re-roots `AccountListRoot` on explicit double-click (`rerootSidebar: true`), when climbing above `AccountListRoot` via breadcrumbs, or when switching root categories.

---

## 5. Region-Based Invalidation & Render Pipeline

Every store action returns and emits a `ReadonlySet<UIRegion>` naming the exact UI areas affected. `ui.ts` subscribes a single `render(regions, state)` coordinator:

| Action | `sidebar` | `header` | `viewControls` | `viewBody` | `details` | Notes |
| --- | :---: | :---: | :---: | :---: | :---: | --- |
| `init` / `applyNavigation` | ✓ | ✓ | ✓ | ✓ | ✓ | Full atomic sync (initial load or `hashchange`). |
| `selectRoot` | ✓ | ✓ | ✓ | ✓ | ✓ | Switches category root, rebuilds sidebar & view list. |
| `selectAccount` *(descendant)* | — | ✓ | ✓ | ✓ | ✓ | Calls lightweight `syncSidebarActive()` instead of rebuilding `<li>`s. |
| `selectAccount` *(reroot / ancestor)* | ✓ | ✓ | ✓ | ✓ | ✓ | Re-roots sidebar list to the newly selected account. |
| `selectView` | — | ✓ | ✓ | ✓ | ✓ | Updates view dropdown, toolbar controls, and main view. |
| `setDateRange` | ✓ | ✓ | ✓ | ✓ | ✓ | Marks `sidebar` dirty because account closed status depends on `EndDate`. |
| `setShowClosedAccounts` | ✓ | ✓ | — | ✓ | ✓ | Refreshes visible accounts and re-renders view data. |
| `setViewOption` | — | — | ✓ | ✓ | ✓ | Updates toolbar in place (preserving focus) and re-renders view body. |
| `excludeSubAccount` / `includeSubAccount` | — | — | ✓ | ✓ | ✓ | Deduplicated; no-op actions emit an empty set. |
| `openDetails` / `closeDetails` | — | — | — | — | ✓ | Only touches `<dialog id="details">`; main view untouched. |

### Out-of-Band Fast Paths (Bypassing Store Mutation)

Three purely presentational interactions intentionally stay outside `AppStore` to avoid unnecessary re-queries:
1. **Theme toggle** (`initTheme` callback): Calls `active.onThemeChange?.(bodyEl, theme)`. HTML table views need zero JS work (CSS custom properties repaint automatically); charts update SVG fills/text in place without re-running `prepare()`.
2. **Sidebar quick filter** (`#accountFilter` `input` event): Filters the displayed `#sidebar ul#accounts` list locally via `filterAccounts()` without modifying `SelectedAccount` or re-rendering `#viewBody`.
3. **Window / container resize** (`ResizeObserver` on `#viewBody`): Debounced with `requestAnimationFrame` and a 4 px jitter threshold; re-invokes `active.render()` only when `active.resizable === true` (the two SVG charts).

---

## 6. Interaction Flows

### Startup & Initial Render

```mermaid
sequenceDiagram
  participant DOM as Document (#importedJournal)
  participant UI as ui.ts (initializeUI)
  participant Domain as account.ts / utils.ts
  participant Hash as hashState.ts
  participant Store as state.ts (AppStore)
  participant View as viewRegistry / controls / views*

  UI->>UI: initTheme(onThemeChange)
  UI->>DOM: read #importedJournal (+ data-encoding)
  UI->>Domain: decodeImportedData() -> loadJournal()
  UI->>Hash: resolveHashNavigation(location.hash)
  UI->>UI: wire static shell listeners, ResizeObserver, hashchange
  UI->>Store: subscribe(render) & init(initialNav)
  Store-->>UI: emit {sidebar, header, viewControls, viewBody, details}
  UI->>View: renderSidebar + renderHeader + syncViewControls + active.render + syncDetailsDialog
```

If decompression, JSON parsing, or journal validation fails, the top-level `initializeUI().catch(...)` renders an accessible `.error-banner` (`role="alert"`) instead of leaving a blank page.

### User Action & Details Modal Flow

```mermaid
sequenceDiagram
  participant User
  participant View as Active View / Toolbar / Sidebar
  participant Store as state.ts (AppStore)
  participant UI as ui.ts (render coordinator)
  participant Dialog as details.ts (<dialog>)

  User->>View: click aggregated cell (or Enter/Space)
  View->>Store: actions.openDetails(group, withSubaccounts)
  Store-->>UI: emit {details}
  UI->>Dialog: syncDetailsDialog(state, () => store.closeDetails())
  Dialog->>Dialog: preparePostingTableModel(topN(20)) -> renderPostingTable -> showModal()

  User->>Dialog: press Escape / click backdrop / click Close
  Dialog->>Store: store.closeDetails()
  Store-->>UI: emit {details}
  UI->>Dialog: syncDetailsDialog(state) -> dialog.close()
```

### Two-Way URL Hash Sync & Browser Back/Forward

```mermaid
sequenceDiagram
  participant User
  participant UI as ui.ts
  participant Hash as hashState.ts
  participant Browser as window.location / hashchange
  participant Store as state.ts

  Note over User,Store: Forward navigation (in-app click)
  User->>Store: selectAccount(Expenses:Food)
  Store-->>UI: emit {header, viewControls, viewBody, details}
  UI->>Hash: stateToHash(state, hashDefaults)
  UI->>Browser: lastWrittenHash = nextHash; location.hash = nextHash
  Browser-->>UI: async hashchange (matches lastWrittenHash -> ignored)

  Note over User,Store: Browser Back / Forward
  User->>Browser: click Back
  Browser-->>UI: hashchange (does not match lastWrittenHash)
  UI->>Hash: resolveHashNavigation(location.hash)
  UI->>Store: syncingFromHash=true; applyNavigation(nav)
  Store-->>UI: emit all regions (hash write skipped via syncingFromHash)
```

Using `location.hash` instead of `history.pushState` ensures Back/Forward and reload preservation work reliably even under `file://` URLs where `pushState` can throw a `SecurityError`.

---

## 7. Layout, Theming & Accessibility

- **Viewport split layout ([`body.html`](body.html), [`styles.css`](styles.css))**: Desktop viewports use a `100vh` flex shell (`#container`) where `#sidebar` (`min-width: 14rem`) and `#viewBody` scroll independently, keeping the header, date range controls, account breadcrumb, and `#viewControls` visible when scrolling long registers. Below `800px`, the layout stacks vertically.
- **Theming ([`src/theme.ts`](src/theme.ts), [`styles.css`](styles.css))**: All chrome and table colors are driven by CSS custom properties on `:root` and `:root[data-theme="dark"]`. Treemap fills use contrast-tuned light/dark blue ranges, and stacked bar labels compute per-color BT.601 luminance (`contrastTextColor`) so numbers remain legible on bright palette colors.
- **Keyboard & screen-reader semantics**:
  - Sidebar accounts, breadcrumbs, and excluded subaccount chips are native `<button type="button">` elements (with `aria-current="page"` on the active sidebar account).
  - Clickable Balances rows, aggregated register headers/cells, treemap nodes, and chart legend entries support `tabindex="0"` and Enter/Space activation via `onActivateKey()`.
  - `#details` uses a native `<dialog>` element (`showModal()`, Escape `cancel` handling, `::backdrop` click detection).
  - Empty date ranges or non-positive chart totals render clear `.empty-state` messages instead of empty tables or zero-domain SVGs.

---

## 8. Extending the Viewer

The layered split is designed so most new features touch only a small, predictable set of files without adding glue code to `ui.ts` or breaking existing views.

### Adding a New View

1. **Create `src/views<Name>.ts`** implementing `ViewDefinition<TModel>` from [`src/viewTypes.ts`](src/viewTypes.ts):
   - Define a plain `TModel` type and a pure `prepare<Name>Model(state, opts)` function (no DOM access; pass explicit dates/filters into `Account` and `utils` helpers).
   - Implement `render<Name>(container, model, actions)`:
     - Handle empty datasets via `renderEmptyState(container, "...")`.
     - Use `createDataTable()` for tabular views or D3 SVG for charts.
     - Wire user interactions through `actions` (`selectAccount`, `excludeSubAccount`, `openDetails`, etc.) and add keyboard support via `<button>` or `tabindex="0"` + `onActivateKey()`.
   - Set optional flags on the exported `<Name>View` object:
     - `requireAggregation: true` if `"None"` aggregation is invalid for this view.
     - `resizable: true` if the view is an SVG chart that should reflow on container resize.
     - `onThemeChange(container, theme)` if theme switches should repaint SVG colors in place without re-running `prepare()`.
2. **Register the view in [`src/viewRegistry.ts`](src/viewRegistry.ts)**:
   - Wrap it with `configureView(<Name>View, options)` inside the relevant root categories in `Views` (and `DefaultViews` if it applies to `Equity`, `Unbalanced`, and unknown roots).
   - No changes are needed in `state.ts` or `ui.ts`: `RegistryViewPolicy` automatically exposes the new view in `#viewSelect` and enforces `requireAggregation`.
3. **Add tests**:
   - Add `spec/views<Name>.spec.ts` testing `prepare<Name>Model()` and `controls()` against existing fixtures (`loadFixture("basic")` or `multicurrency`).
   - Update expected category view lists in [`spec/views.spec.ts`](spec/views.spec.ts).

### Adding a New View Option & Toolbar Control

**Using an existing `ControlSpec` kind (`checkbox`, `number`, `select`, `chips`):**
1. Add the option and its default to `ViewOptions` and `defaultState()` in [`src/state.ts`](src/state.ts) (plus any clamping or invariant inside `setViewOption()`).
2. Return a `ControlSpec` descriptor from the view's `controls(state, actions)` calling `actions.setViewOption({ MyOption: value })`. If multiple views share the control, add a small factory helper to [`src/viewTypes.ts`](src/viewTypes.ts) (alongside `balanceDepthControl`, `aggregateControl`, etc.).
3. Read `state.View.MyOption` in the view's `prepare()` function.
4. Add state clamping/default tests in [`spec/state.spec.ts`](spec/state.spec.ts) and view-model tests in `spec/views<Name>.spec.ts`.

`syncViewControls()` handles mounting, focus-preserving in-place updates, and callback binding automatically—no changes are needed in `controls.ts` or `ui.ts`.

**Adding a new `ControlSpec` kind** (e.g., a range slider or segmented toggle):
1. Add the new union member to `ControlSpec` in [`src/controls.ts`](src/controls.ts).
2. Handle it in `controlsSignature()` (include any fields that change DOM structure), `buildControls()`, and the in-place update switch in `syncViewControls()`.
3. Style it in [`styles.css`](styles.css) using the existing `--control-*` theme tokens.

### Adding a New Global Shell Control or Bookmarkable Parameter

1. **Markup & styling**: Add the static element to [`body.html`](body.html) with a unique `id` and accessible label (`<label for>` or `aria-label`), and style it in [`styles.css`](styles.css).
2. **State & invalidation**: Add the field to `AppState` / `defaultState()` and an explicit action method in [`src/state.ts`](src/state.ts) returning only the `UIRegion`s it affects. Add transition tests in [`spec/state.spec.ts`](spec/state.spec.ts).
3. **Shell wiring**: Export its selector constant in [`src/ui.ts`](src/ui.ts), attach its DOM listener once during `initializeUI()`, and reflect its state in `renderHeader()` or `renderSidebar()`.
4. **URL hash persistence *(optional)***: If the setting should survive page reloads and browser Back/Forward, add it to `HashStateParams` / `HashDefaults`, `encodeHash()`, `decodeHash()`, `stateToHash()`, and `resolveHashNavigation()` in [`src/hashState.ts`](src/hashState.ts), pass it into `store.init()` / `store.applyNavigation()`, and add round-trip tests in [`spec/hashState.spec.ts`](spec/hashState.spec.ts).

### Adding a New Domain Query or Aggregation

1. Implement the helper in [`src/account.ts`](src/account.ts) or [`src/utils.ts`](src/utils.ts) taking explicit dates, `AccountFilterOptions`, or `AggregationStyle` parameters—never importing `state.ts` or `d3-selection`.
2. Prefer adding `.test` fixture stanzas in `spec/fixtures/*.test` (extending `runCommand()` in [`spec/fixtures.spec.ts`](spec/fixtures.spec.ts) if a new query shape recurs), or add targeted unit tests in [`spec/account.spec.ts`](spec/account.spec.ts) / [`spec/utils.spec.ts`](spec/utils.spec.ts).

### Verification After Extending

```sh
npm --prefix cmd/coin2html/js run lint
npm --prefix cmd/coin2html/js test
npm --prefix cmd/coin2html/js run build
```

When ready to update the embedded Go binary and demo HTML (`examples/yearly/viewer/index.html`), run `make coin && make test && make coin2html examples` from the repository root.

---

## 9. Testing Architecture

Because domain, state, policies, and view models are pure TypeScript:
- **Fixture tests** ([`spec/fixtures.spec.ts`](spec/fixtures.spec.ts)) run Go-style `.test` journals against `Account` / `utils` queries using checked-in `.json` snapshots (`make coin && make fixtures-ts`).
- **Pure unit tests** cover domain models (`account.spec.ts`, `commodity.spec.ts`, `utils.spec.ts`), state machine transitions and invariants (`state.spec.ts`), URL hash round-tripping (`hashState.spec.ts`), date-range presets/stepping (`dateRange.spec.ts`), theme persistence (`theme.spec.ts`), view registry (`views.spec.ts`), and all four view models (`viewsBalances.spec.ts`, `viewsBalancesChart.spec.ts`, `viewsRegister.spec.ts`, `viewsAggregatedRegisterChart.spec.ts`).
- **DOM & integration testing**: `ui.ts` guards auto-bootstrap on `document.getElementById("importedJournal")` and exports `initializeUI()` returning the `AppStore`, making it directly compatible with the virtual-DOM test harness outlined in [`doc/js-dom-testing-plan.md`](../../../doc/js-dom-testing-plan.md).
