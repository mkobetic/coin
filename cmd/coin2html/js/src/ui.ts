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
import { type AppState, createStore, type UIRegion } from "./state";
import { initTheme } from "./theme";
import {
  dateToString,
  decodeImportedData,
  parseDate,
  shortenAccountName,
} from "./utils";
import {
  RegistryViewPolicy,
  resolveActiveView,
  viewsForRoot,
} from "./viewRegistry";

export const RootAccountSelect = "#sidebar select#root";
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
  const initialAccount = Accounts.Assets ?? Roots[0];
  if (!initialAccount) {
    throw new Error("Journal contains no accounts");
  }

  const minDate = dateToString(new Date(MinDate.getFullYear(), 0, 1));
  const maxDate = dateToString(new Date(MaxDate.getFullYear() + 1, 0, 1));
  const presets = buildDateRangePresets(MinDate, MaxDate);

  const renderSidebar = (state: Readonly<AppState>) => {
    const rootName = state.SelectedAccount.getRootAccount().fullName;
    select(RootAccountSelect).property("value", rootName);
    select(AccountList)
      .selectAll<HTMLLIElement, Account>("li")
      .data(
        state.AccountListRoot.allChildren({
          asOf: state.EndDate,
          includeClosed: state.ShowClosedAccounts,
        }),
      )
      .join("li")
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
      .append("a")
      .text((acc) => acc.name)
      .on("click", (_, acc) => {
        store.selectAccount(acc);
      });
    select(AccountCommodity).text(` (${account.commodity})`);
  };

  const render = (
    regions: ReadonlySet<UIRegion>,
    state: Readonly<AppState>,
  ) => {
    if (regions.has("sidebar")) renderSidebar(state);
    if (regions.has("header")) renderHeader(state);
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
      if (account) store.selectRoot(account);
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

  store.subscribe(render);
  store.init({
    account: initialAccount,
    startDate: MinDate,
    endDate: MaxDate,
    showClosedAccounts: false,
  });

  return store;
}

if (
  typeof document !== "undefined" &&
  document.getElementById("importedJournal")
) {
  initializeUI().catch((err) => {
    console.error("Failed to initialize viewer:", err);
    showStartupError(err);
  });
}
