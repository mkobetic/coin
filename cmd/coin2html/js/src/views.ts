import { select } from "d3-selection";
import { timeMonth, timeWeek, timeYear } from "d3-time";
import type { Account } from "./account";
import { type PostingGroup, shortenAccountName, topN } from "./utils";
import { viewAggregatedRegisterChart } from "./viewsAggregatedRegisterChart";
import { viewBalances } from "./viewsBalances";
import { viewBalancesChart } from "./viewsBalancesChart";
import {
  renderPostings,
  renderPostingsWithSubAccounts,
  viewRegister,
} from "./viewsRegister";

export const Aggregation = {
  None: null,
  Weekly: timeWeek,
  Monthly: timeMonth,
  Quarterly: timeMonth.every(3),
  Yearly: timeYear,
};

export enum AggregationStyle {
  Flows = "Flows", // sum of flows for the period
  Balances = "Balances", // balance at the end of the period
}

function defaultState() {
  return {
    // All these must be set after loading of data is finished, see initializeUI()
    SelectedAccount: undefined as unknown as Account, // currently viewed account
    AccountListRoot: undefined as unknown as Account, // account used to generate the account list
    SelectedView: "Balances",
    StartDate: new Date(),
    EndDate: new Date(),
    ShowClosedAccounts: false,
    View: {
      // Should we recurse into subaccounts
      ShowSubAccounts: false,
      ExcludeSubAccounts: [] as Account[],
      ShowNotes: false, // Show notes in register view
      Aggregate: "None" as keyof typeof Aggregation,
      // How many largest subaccounts to show when aggregating.
      AggregatedSubAccountMax: 5,
      AggregationStyle: AggregationStyle.Flows as AggregationStyle,
      ShowLocation: false, // Show transaction location info
      BalanceDepth: 3, // How many levels of subaccounts to show in balance view
    },
  };
}

// UI State
export const State = defaultState();

export function resetState() {
  Object.assign(State, defaultState());
}

// Available view types by account category.
// These define what is offered in the view drop-down.
// All types have Register.
export const Views = {
  Assets: {
    Balances: viewBalances,
    Register: viewRegister,
    "Balances - Chart": viewBalancesChart,
    "Aggregated Register - Chart": viewAggregatedRegisterChart,
  },
  Liabilities: {
    Balances: viewBalances,
    Register: () => viewRegister({ negated: true }),
    "Balances - Chart": () => viewBalancesChart({ negated: true }),
    "Aggregated Register - Chart": () =>
      viewAggregatedRegisterChart({ negated: true }),
  },
  Income: {
    Balances: viewBalances,
    Register: () =>
      viewRegister({
        negated: true,
        aggregatedTotal: true,
      }),
    "Balances - Chart": () => viewBalancesChart({ negated: true }),
    "Aggregated Register - Chart": () =>
      viewAggregatedRegisterChart({ negated: true }),
  },
  Expenses: {
    Balances: viewBalances,
    Register: () =>
      viewRegister({
        aggregatedTotal: true,
      }),
    "Balances - Chart": viewBalancesChart,
    "Aggregated Register - Chart": viewAggregatedRegisterChart,
  },
  Equity: {
    Balances: viewBalances,
    Register: viewRegister,
  },
  Unbalanced: {
    Balances: viewBalances,
    Register: viewRegister,
  },
};

export const DefaultViews: Record<string, () => void> = {
  Balances: viewBalances,
  Register: viewRegister,
};

export function viewsForRoot(rootName: string): Record<string, () => void> {
  return Views[rootName as keyof typeof Views] ?? DefaultViews;
}

export function parsePositiveInt(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(1, parsed);
}

// View components

export function addIncludeSubAccountsInput(containerSelector: string) {
  const container = select(containerSelector);
  container
    .append("label")
    .attr("for", "includeSubAccounts")
    .text("SubAccounts");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      State.View.ShowSubAccounts = input.checked;
      updateView();
    })
    .attr("id", "includeSubAccounts")
    .attr("type", "checkbox")
    .property("checked", State.View.ShowSubAccounts);
}

export function addIncludeNotesInput(containerSelector: string) {
  const container = select(containerSelector);
  container.append("label").attr("for", "includeNotes").text("Show Notes");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      State.View.ShowNotes = input.checked;
      updateView();
    })
    .attr("id", "includeNotes")
    .attr("type", "checkbox")
    .property("checked", State.View.ShowNotes);
}

export function addShowLocationInput(containerSelector: string) {
  const container = select(containerSelector);
  container.append("label").attr("for", "showLocation").text("Show Location");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      State.View.ShowLocation = input.checked;
      updateView();
    })
    .attr("id", "showLocation")
    .attr("type", "checkbox")
    .property("checked", State.View.ShowLocation);
}

export function addSubAccountMaxInput(containerSelector: string) {
  const container = select(containerSelector);
  container.append("label").attr("for", "subAccountMax").text("SubAccount Max");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const value = parsePositiveInt(
        input.value,
        State.View.AggregatedSubAccountMax,
      );
      State.View.AggregatedSubAccountMax = value;
      input.value = String(value);
      updateView();
    })
    .attr("id", "subAccountMax")
    .attr("type", "number")
    .attr("min", 1)
    .property("value", State.View.AggregatedSubAccountMax);
}

export function addBalanceDepthInput(containerSelector: string) {
  const container = select(containerSelector);
  container.append("label").attr("for", "balanceDepth").text("Depth");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const value = parsePositiveInt(input.value, State.View.BalanceDepth);
      State.View.BalanceDepth = value;
      input.value = String(value);
      updateView();
    })
    .attr("id", "balanceDepth")
    .attr("type", "number")
    .attr("min", 1)
    .property("value", State.View.BalanceDepth);
}

export function addAggregateInput(
  containerSelector: string,
  options?: {
    includeNone?: boolean;
  },
) {
  const opts = { includeNone: true }; // defaults
  Object.assign(opts, options);
  const container = select(containerSelector);
  container.append("label").attr("for", "aggregate").text("Aggregate");
  const aggregate = container.append("select").attr("id", "aggregate");
  aggregate.on("change", (e) => {
    const select = e.currentTarget as HTMLSelectElement;
    const selected = select.options[select.selectedIndex].value;
    State.View.Aggregate = selected as keyof typeof Aggregation;
    updateView();
  });
  const data = Object.keys(Aggregation).filter(
    (k) => opts.includeNone || k != "None",
  );
  if (!opts.includeNone && State.View.Aggregate == "None") {
    State.View.Aggregate = data[0] as keyof typeof Aggregation;
    updateAggregationForTimeRange();
  }
  aggregate
    .selectAll("option")
    .data(data)
    .join("option")
    .property("selected", (v) => v == State.View.Aggregate)
    .property("value", (v) => v)
    .text((v) => v);
}

export function addAggregationStyleInput(containerSelector: string) {
  const container = select(containerSelector);
  const aggregate = container.append("select").attr("id", "aggregationStyle");
  aggregate.on("change", (e) => {
    const select = e.currentTarget as HTMLSelectElement;
    const selected = select.options[select.selectedIndex].value;
    State.View.AggregationStyle = selected as AggregationStyle;
    updateView();
  });
  aggregate
    .selectAll("option")
    .data(Object.keys(AggregationStyle))
    .join("option")
    .property("selected", (v) => v == State.View.AggregationStyle)
    .property("value", (v) => v)
    .text((v) => v);
}

export function addExcludedSubAccountsSpan(
  containerSelector: string,
  account: Account,
) {
  const container = select(containerSelector);
  container.append("label").attr("for", "excludedSubAccounts").text("Exclude");
  const aggregate = container.append("span").attr("id", "excludedSubAccounts");
  aggregate
    .selectAll("span")
    .data(State.View.ExcludeSubAccounts)
    .join("span")
    .on("click", (_, d) => {
      const i = State.View.ExcludeSubAccounts.indexOf(d);
      if (i >= 0) State.View.ExcludeSubAccounts.splice(i, 1);
      updateView();
    })
    .text((v) => ` ${account.relativeName(v)}`);
}

// UI Node Selectors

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
export const Details = "dialog#details";

export function emptyElement(selector: string) {
  (select(selector).node() as Element).replaceChildren();
}

// UI Events

export function updateView() {
  const account = State.SelectedAccount.getRootAccount();
  const selectedViews = viewsForRoot(account.name);
  const view =
    selectedViews[State.SelectedView] ?? Object.values(selectedViews)[0];
  view();
}

export function updateAggregationForTimeRange() {
  if (State.View.Aggregate == "None") return;
  const days =
    (State.EndDate.getTime() - State.StartDate.getTime()) /
    (1000 * 60 * 60 * 24);
  if (days < 180) State.View.Aggregate = "Weekly";
  else if (days < 3 * 180) State.View.Aggregate = "Monthly";
  else if (days < 5 * 365) State.View.Aggregate = "Quarterly";
  else State.View.Aggregate = "Yearly";
}

export function updateAccount() {
  const account = State.SelectedAccount;
  State.View.ExcludeSubAccounts = [];
  const spans = select(AccountName)
    .selectAll("span.account")
    .data(account.withAllParents())
    .join("span")
    .classed("account", true)
    .text((d) => (d.parent ? ":" : ""));
  spans
    .append("a")
    .text((acc: Account) => acc.name)
    .on("click", (_: Event, acc: Account) => {
      State.SelectedAccount = acc;
      if (acc.isParentOf(State.AccountListRoot)) updateAccounts();
      else updateAccount();
    });
  select(AccountCommodity).text(` (${account.commodity})`);
  updateView();
}

export function addViewSelect() {
  emptyElement(ViewSelect);
  const account = State.SelectedAccount.getRootAccount();
  const selectedViews = Object.keys(viewsForRoot(account.name));
  if (!selectedViews.includes(State.SelectedView))
    State.SelectedView = selectedViews[0];
  select(ViewSelect)
    .on("change", (e) => {
      const select = e.currentTarget as HTMLSelectElement;
      State.SelectedView = select.options[select.selectedIndex].value;
      updateView();
    })
    .selectAll("option")
    .data(selectedViews)
    .join("option")
    .property("selected", (l) => l == State.SelectedView)
    .text((l) => l);
}

type liWithAccount = HTMLLIElement & { __data__: Account };
export function addAccountList() {
  State.AccountListRoot = State.SelectedAccount;
  select(AccountList)
    .selectAll("li")
    .data(State.AccountListRoot.allChildren())
    .join("li")
    .text((d) => shortenAccountName(State.SelectedAccount.relativeName(d), 40))
    .on("click", (e: Event) => {
      State.SelectedAccount = (e.currentTarget as liWithAccount).__data__;
      updateAccount();
    })
    .on("dblclick", (e: Event) => {
      State.SelectedAccount = (e.currentTarget as liWithAccount).__data__;
      updateAccounts();
    });
}

export function updateAccounts() {
  addViewSelect();
  addAccountList();
  updateAccount();
}

export function showDetails(g: PostingGroup, withSubaccounts = false) {
  emptyElement(Details);
  const details = select<HTMLDialogElement, unknown>(Details);
  const dialog = details.node();
  const close = () => {
    if (dialog?.open) dialog.close();
  };
  details
    .insert("button")
    .attr("type", "button")
    .attr("class", "details-close")
    .attr("aria-label", "Close details")
    .text("× Close")
    .on("click", close);
  details.on("click", (e: MouseEvent) => {
    if (!dialog || e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inDialog =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!inDialog) close();
  });
  const account = State.SelectedAccount;
  const data = topN(g.postings, 20, account.commodity);
  const options = {
    negated: false,
    showLocation: true,
  };
  if (withSubaccounts)
    renderPostingsWithSubAccounts(account, data, Details, options);
  else renderPostings(account, data, Details, options);

  if (dialog && !dialog.open) {
    dialog.showModal();
  }
}
export function addTableWithHeader(
  containerSelector: string,
  labels: string[],
) {
  const table = select(containerSelector)
    .append("table")
    .classed("data-table", true);
  table
    .append("thead")
    .append("tr")
    .selectAll("th")
    .data(labels)
    .join("th")
    .text((d) => d);
  return table;
}
