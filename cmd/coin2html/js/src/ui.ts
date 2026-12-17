/**
 * Viewer entrypoint and top-level shell coordinator.
 *
 * Boots the journal from `#importedJournal`, creates the centralized `AppStore`,
 * wires static shell event listeners once, and subscribes a region-driven
 * renderer that updates only the invalidated parts of the DOM (sidebar, header,
 * `#viewControls`, `#viewBody`, and `#details`), along with `ResizeObserver`
 * chart reflow and `hashchange` Back/Forward navigation.
 */
import { select } from "d3-selection";
import {
  type Account,
  Accounts,
  loadJournal,
  MaxDate,
  MinDate,
  Roots,
} from "./account";
import { syncViewControls } from "./controls";
import {
  buildDateRangePresets,
  CUSTOM_PRESET_ID,
  canStepDateRange,
  formatRangeTooltip,
  matchDateRangePreset,
  stepDateRange,
} from "./dateRange";
import { syncDetailsDialog } from "./details";
import {
  type HashDefaults,
  resolveHashNavigation,
  stateToHash,
} from "./hashState";
import { type AppState, createStore, type UIRegion } from "./state";
import { initTheme } from "./theme";
import {
  dateToString,
  decodeImportedData,
  filterAccounts,
  parseDate,
  shortenAccountName,
} from "./utils";
import {
  RegistryViewPolicy,
  resolveActiveView,
  viewsForRoot,
} from "./viewRegistry";

export const RootAccountSelect = "#sidebar select#root";
export const AccountFilterInput = "#sidebar input#accountFilter";
export const AccountList = "#sidebar ul#accounts";
export const ViewSelect = "#main #controls select#viewSelect";
export const DateRangeSelect = "#main #controls select#dateRange";
export const DatePrevButton = "#main #controls button#datePrev";
export const DateNextButton = "#main #controls button#dateNext";
export const StartDateInput = "#main #controls input#start";
export const EndDateInput = "#main #controls input#end";
export const ShowClosedAccounts = "#main #controls input#closedAccounts";
export const AccountName = "#main output#account span#name";
export const AccountCommodity = "#main output#account span#commodity";
export const MainView = "#main section#viewContent";
export const ViewControls = "#main #viewControls";
export const ViewBody = "#main #viewBody";

export async function getImportedData(id: string): Promise<string> {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing imported data element #${id}`);
  return decodeImportedData(el.textContent ?? "", el.dataset.encoding);
}

function showStartupError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const target =
    document.querySelector(ViewBody) ??
    document.querySelector(MainView) ??
    document.body ??
    document.documentElement;
  if (!target) return;
  const banner = document.createElement("div");
  banner.className = "error-banner";
  banner.setAttribute("role", "alert");
  banner.textContent = `Failed to load journal: ${message}`;
  target.replaceChildren(banner);
}

function normalizeHash(hash: string): string {
  return hash === "#" ? "" : hash;
}

export async function initializeUI() {
  const store = createStore(RegistryViewPolicy);
  const actions = store.actions;

  initTheme((theme) => {
    if (!store.state.SelectedAccount) return;
    const bodyEl = document.querySelector<HTMLElement>(ViewBody);
    if (!bodyEl) return;
    const active = resolveActiveView(store.state);
    active.onThemeChange?.(bodyEl, theme);
  });

  // Load journal before initializing the UI state.
  loadJournal(await getImportedData("importedJournal"));
  const defaultAccount = Accounts.Assets ?? Roots[0];
  if (!defaultAccount) {
    throw new Error("Journal contains no accounts");
  }

  const defaultView = Object.keys(
    viewsForRoot(defaultAccount.getRootAccount().name),
  )[0];
  const hashDefaults: HashDefaults = {
    account: defaultAccount.fullName,
    view: defaultView,
    from: dateToString(MinDate),
    to: dateToString(MaxDate),
    closed: false,
  };

  const minDate = dateToString(new Date(MinDate.getFullYear(), 0, 1));
  const maxDate = dateToString(new Date(MaxDate.getFullYear() + 1, 0, 1));
  const presets = buildDateRangePresets(MinDate, MaxDate);

  // Track local sidebar filter and re-entrancy guards for two-way hash sync:
  // writing `location.hash` fires an async `hashchange`, so `lastWrittenHash`
  // lets the listener ignore our own writes while still handling Back/Forward.
  let accountFilter = "";
  let syncingFromHash = false;
  let lastWrittenHash: string | null = null;

  // Lightweight active-item update used when selection changes without
  // re-rooting or changing the visible sidebar account list.
  const syncSidebarActive = (state: Readonly<AppState>) => {
    select(AccountList)
      .selectAll<HTMLButtonElement, Account>("button.account-item")
      .classed("selected", (d) => d === state.SelectedAccount)
      .attr("aria-current", (d) =>
        d === state.SelectedAccount ? "page" : null,
      );
  };

  const renderSidebar = (state: Readonly<AppState>) => {
    const rootName = state.SelectedAccount.getRootAccount().fullName;
    select(RootAccountSelect).property("value", rootName);
    const visible = filterAccounts(
      state.AccountListRoot.allChildren({
        asOf: state.EndDate,
        includeClosed: state.ShowClosedAccounts,
      }),
      state.AccountListRoot,
      accountFilter,
    );
    const items = select(AccountList)
      .selectAll<HTMLLIElement, Account>("li")
      .data(visible, (d) => d.fullName)
      .join("li");
    items
      .selectAll<HTMLButtonElement, Account>("button.account-item")
      .data((d) => [d])
      .join("button")
      .attr("type", "button")
      .attr("class", "account-item")
      .attr("title", (d) => d.fullName)
      .classed("selected", (d) => d === state.SelectedAccount)
      .attr("aria-current", (d) =>
        d === state.SelectedAccount ? "page" : null,
      )
      .text((d) =>
        shortenAccountName(state.AccountListRoot.relativeName(d), 40),
      )
      .on("click", (_, d) => {
        store.selectAccount(d);
      })
      .on("dblclick", (_, d) => {
        store.selectAccount(d, { rerootSidebar: true });
      });
  };

  const renderHeader = (state: Readonly<AppState>) => {
    // Date controls
    select(StartDateInput).property("value", dateToString(state.StartDate));
    select(EndDateInput).property("value", dateToString(state.EndDate));
    const matched = matchDateRangePreset(
      state.StartDate,
      state.EndDate,
      presets,
    );
    select(DateRangeSelect).property("value", matched);
    select(DatePrevButton)
      .property(
        "disabled",
        !canStepDateRange(state.StartDate, state.EndDate, MinDate, MaxDate, -1),
      )
      .attr(
        "title",
        formatRangeTooltip(
          -1,
          state.StartDate,
          state.EndDate,
          MinDate,
          MaxDate,
        ),
      );
    select(DateNextButton)
      .property(
        "disabled",
        !canStepDateRange(state.StartDate, state.EndDate, MinDate, MaxDate, 1),
      )
      .attr(
        "title",
        formatRangeTooltip(1, state.StartDate, state.EndDate, MinDate, MaxDate),
      );

    // Closed accounts checkbox
    select(ShowClosedAccounts).property("checked", state.ShowClosedAccounts);

    // View select options for active root category
    const rootAccount = state.SelectedAccount.getRootAccount();
    const availableViews = Object.keys(viewsForRoot(rootAccount.name));
    select(ViewSelect)
      .selectAll("option")
      .data(availableViews)
      .join("option")
      .attr("value", (l) => l)
      .property("selected", (l) => l == state.SelectedView)
      .text((l) => l);

    // Breadcrumb heading & commodity
    const account = state.SelectedAccount;
    const spans = select(AccountName)
      .selectAll<HTMLSpanElement, Account>("span.account")
      .data(account.withAllParents())
      .join("span")
      .classed("account", true)
      .text((d) => (d.parent ? ":" : ""));
    spans
      .append("button")
      .attr("type", "button")
      .attr("class", "breadcrumb-link")
      .text((acc) => acc.name)
      .on("click", (_, acc) => {
        store.selectAccount(acc);
      });
    select(AccountCommodity).text(` (${account.commodity})`);
  };

  // Write via `location.hash` (not `history.pushState`) so history entries
  // work when the self-contained HTML file is opened directly via `file://`.
  const syncHashFromState = (state: Readonly<AppState>) => {
    if (syncingFromHash || !globalThis.location) return;
    const nextHash = stateToHash(state, hashDefaults);
    const currentHash = normalizeHash(globalThis.location.hash ?? "");
    if (nextHash !== currentHash) {
      try {
        lastWrittenHash = nextHash;
        globalThis.location.hash = nextHash;
      } catch {
        lastWrittenHash = null;
      }
    }
  };

  const render = (
    regions: ReadonlySet<UIRegion>,
    state: Readonly<AppState>,
  ) => {
    if (regions.has("sidebar")) {
      renderSidebar(state);
    } else if (regions.has("header")) {
      syncSidebarActive(state);
    }
    if (regions.has("header")) {
      renderHeader(state);
      syncHashFromState(state);
    }
    const active = resolveActiveView(state);
    if (regions.has("viewControls")) {
      const controlsEl = document.querySelector<HTMLElement>(ViewControls);
      if (controlsEl) {
        syncViewControls(controlsEl, active.controls(state, actions));
      }
    }
    if (regions.has("viewBody")) {
      const bodyEl = document.querySelector<HTMLElement>(ViewBody);
      if (bodyEl) {
        active.render(bodyEl, state, actions);
      }
    }
    if (regions.has("details")) {
      syncDetailsDialog(state, () => store.closeDetails());
    }
  };

  // Wire static shell event handlers once.
  select(AccountFilterInput).on("input", (e) => {
    accountFilter = (e.currentTarget as HTMLInputElement).value;
    if (store.state.SelectedAccount) {
      renderSidebar(store.state);
    }
  });

  select(DateRangeSelect)
    .on("change", (e) => {
      const sel = e.currentTarget as HTMLSelectElement;
      const preset = presets.find((p) => p.id === sel.value);
      if (preset?.range) {
        store.setDateRange(
          new Date(preset.range.start),
          new Date(preset.range.end),
        );
      }
    })
    .selectAll("option")
    .data(presets)
    .join("option")
    .attr("value", (d) => d.id)
    .property("disabled", (d) => d.id === CUSTOM_PRESET_ID)
    .text((d) => d.label);

  select(DatePrevButton).on("click", () => {
    const next = stepDateRange(
      store.state.StartDate,
      store.state.EndDate,
      MinDate,
      MaxDate,
      -1,
    );
    store.setDateRange(next.start, next.end);
  });

  select(DateNextButton).on("click", () => {
    const next = stepDateRange(
      store.state.StartDate,
      store.state.EndDate,
      MinDate,
      MaxDate,
      1,
    );
    store.setDateRange(next.start, next.end);
  });

  select(EndDateInput)
    .property("min", minDate)
    .property("max", maxDate)
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const end = input.value ? parseDate(input.value) : new Date(MaxDate);
      const start =
        end < store.state.StartDate ? new Date(end) : store.state.StartDate;
      store.setDateRange(start, end);
    });

  select(StartDateInput)
    .property("min", minDate)
    .property("max", maxDate)
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const start = input.value ? parseDate(input.value) : new Date(MinDate);
      const end =
        start > store.state.EndDate ? new Date(start) : store.state.EndDate;
      store.setDateRange(start, end);
    });

  select(ViewSelect).on("change", (e) => {
    const sel = e.currentTarget as HTMLSelectElement;
    store.selectView(sel.value);
  });

  select(RootAccountSelect)
    .on("change", (e) => {
      const sel = e.currentTarget as HTMLSelectElement;
      const account = Accounts[sel.value];
      if (account) {
        accountFilter = "";
        select(AccountFilterInput).property("value", "");
        store.selectRoot(account);
      }
    })
    .selectAll("option")
    .data(Roots)
    .join("option")
    .attr("value", (d) => d.fullName)
    .text((d) => d.fullName);

  select(ShowClosedAccounts).on("change", (e) => {
    const input = e.currentTarget as HTMLInputElement;
    store.setShowClosedAccounts(input.checked);
  });

  // Re-render resizable SVG charts cleanly on container width changes.
  // Debounce with `requestAnimationFrame` and ignore sub-4px jitter (e.g.
  // scrollbar appearance) to avoid redundant redraws.
  const bodyEl = document.querySelector<HTMLElement>(ViewBody);
  if (bodyEl && typeof ResizeObserver !== "undefined") {
    let lastWidth = bodyEl.clientWidth;
    let rafId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const nextWidth = Math.round(
        entries[0]?.contentRect.width ?? bodyEl.clientWidth,
      );
      if (nextWidth <= 0 || Math.abs(nextWidth - lastWidth) < 4) return;
      lastWidth = nextWidth;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!store.state.SelectedAccount) return;
        const active = resolveActiveView(store.state);
        if (active.resizable) {
          active.render(bodyEl, store.state, actions);
        }
      });
    });
    observer.observe(bodyEl);
  }

  // Sync navigation state when user uses browser Back/Forward.
  globalThis.addEventListener?.("hashchange", () => {
    const currentHash = normalizeHash(globalThis.location?.hash ?? "");
    if (lastWrittenHash !== null && currentHash === lastWrittenHash) {
      lastWrittenHash = null;
      return;
    }
    lastWrittenHash = null;
    syncingFromHash = true;
    try {
      const nav = resolveHashNavigation(currentHash, {
        accounts: Accounts,
        defaultAccount,
        minDate: MinDate,
        maxDate: MaxDate,
      });
      store.applyNavigation(nav);
    } finally {
      syncingFromHash = false;
    }
  });

  store.subscribe(render);

  const initialNav = resolveHashNavigation(globalThis.location?.hash ?? "", {
    accounts: Accounts,
    defaultAccount,
    minDate: MinDate,
    maxDate: MaxDate,
  });
  syncingFromHash = true;
  try {
    store.init(initialNav);
  } finally {
    syncingFromHash = false;
  }

  return store;
}

// Guard auto-bootstrap so importing `ui.ts` in Node tests does not execute
// until a test explicitly mounts `#importedJournal` and calls `initializeUI()`.
if (
  typeof document !== "undefined" &&
  document.getElementById("importedJournal")
) {
  initializeUI().catch((err) => {
    console.error("Failed to initialize viewer:", err);
    showStartupError(err);
  });
}
