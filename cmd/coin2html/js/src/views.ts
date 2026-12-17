import { select } from "d3-selection";
import type { Account } from "./account";
import type { AppState, ViewActions, ViewPolicy } from "./state";
import { Aggregation, AggregationStyle } from "./utils";
import { viewAggregatedRegisterChart } from "./viewsAggregatedRegisterChart";
import { viewBalances } from "./viewsBalances";
import { viewBalancesChart } from "./viewsBalancesChart";
import { viewRegister } from "./viewsRegister";

export { Aggregation, AggregationStyle };

export type ViewRenderer = (
  state: Readonly<AppState>,
  actions: ViewActions,
) => void;

// Available view types by account category.
// These define what is offered in the view drop-down.
// All types have Register.
export const Views: Record<string, Record<string, ViewRenderer>> = {
  Assets: {
    Balances: viewBalances,
    Register: viewRegister,
    "Balances - Chart": viewBalancesChart,
    "Aggregated Register - Chart": viewAggregatedRegisterChart,
  },
  Liabilities: {
    Balances: viewBalances,
    Register: (state, actions) =>
      viewRegister(state, actions, { negated: true }),
    "Balances - Chart": (state, actions) =>
      viewBalancesChart(state, actions, { negated: true }),
    "Aggregated Register - Chart": (state, actions) =>
      viewAggregatedRegisterChart(state, actions, { negated: true }),
  },
  Income: {
    Balances: viewBalances,
    Register: (state, actions) =>
      viewRegister(state, actions, {
        negated: true,
        aggregatedTotal: true,
      }),
    "Balances - Chart": (state, actions) =>
      viewBalancesChart(state, actions, { negated: true }),
    "Aggregated Register - Chart": (state, actions) =>
      viewAggregatedRegisterChart(state, actions, { negated: true }),
  },
  Expenses: {
    Balances: viewBalances,
    Register: (state, actions) =>
      viewRegister(state, actions, {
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

export const DefaultViews: Record<string, ViewRenderer> = {
  Balances: viewBalances,
  Register: viewRegister,
};

export function viewsForRoot(rootName: string): Record<string, ViewRenderer> {
  return Views[rootName] ?? DefaultViews;
}

export function viewRequiresAggregation(viewId: string): boolean {
  return viewId === "Aggregated Register - Chart";
}

export const RegistryViewPolicy: ViewPolicy = {
  availableViews(rootName: string): string[] {
    return Object.keys(viewsForRoot(rootName));
  },
  requiresAggregation: viewRequiresAggregation,
};

export function parsePositiveInt(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(1, parsed);
}

// View components

export function addIncludeSubAccountsInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  container
    .append("label")
    .attr("for", "includeSubAccounts")
    .text("SubAccounts");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      actions.setViewOption({ ShowSubAccounts: input.checked });
    })
    .attr("id", "includeSubAccounts")
    .attr("type", "checkbox")
    .property("checked", state.View.ShowSubAccounts);
}

export function addIncludeNotesInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  container.append("label").attr("for", "includeNotes").text("Show Notes");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      actions.setViewOption({ ShowNotes: input.checked });
    })
    .attr("id", "includeNotes")
    .attr("type", "checkbox")
    .property("checked", state.View.ShowNotes);
}

export function addShowLocationInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  container.append("label").attr("for", "showLocation").text("Show Location");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      actions.setViewOption({ ShowLocation: input.checked });
    })
    .attr("id", "showLocation")
    .attr("type", "checkbox")
    .property("checked", state.View.ShowLocation);
}

export function addSubAccountMaxInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  container.append("label").attr("for", "subAccountMax").text("SubAccount Max");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const value = parsePositiveInt(
        input.value,
        state.View.AggregatedSubAccountMax,
      );
      input.value = String(value);
      actions.setViewOption({ AggregatedSubAccountMax: value });
    })
    .attr("id", "subAccountMax")
    .attr("type", "number")
    .attr("min", 1)
    .property("value", state.View.AggregatedSubAccountMax);
}

export function addBalanceDepthInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  container.append("label").attr("for", "balanceDepth").text("Depth");
  container
    .append("input")
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const value = parsePositiveInt(input.value, state.View.BalanceDepth);
      input.value = String(value);
      actions.setViewOption({ BalanceDepth: value });
    })
    .attr("id", "balanceDepth")
    .attr("type", "number")
    .attr("min", 1)
    .property("value", state.View.BalanceDepth);
}

export function addAggregateInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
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
    const sel = e.currentTarget as HTMLSelectElement;
    const selected = sel.options[sel.selectedIndex].value;
    actions.setViewOption({
      Aggregate: selected as keyof typeof Aggregation,
    });
  });
  const data = Object.keys(Aggregation).filter(
    (k) => opts.includeNone || k != "None",
  );
  aggregate
    .selectAll("option")
    .data(data)
    .join("option")
    .property("selected", (v) => v == state.View.Aggregate)
    .property("value", (v) => v)
    .text((v) => v);
}

export function addAggregationStyleInput(
  containerSelector: string,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  const aggregate = container.append("select").attr("id", "aggregationStyle");
  aggregate.on("change", (e) => {
    const sel = e.currentTarget as HTMLSelectElement;
    const selected = sel.options[sel.selectedIndex].value;
    actions.setViewOption({ AggregationStyle: selected as AggregationStyle });
  });
  aggregate
    .selectAll("option")
    .data(Object.keys(AggregationStyle))
    .join("option")
    .property("selected", (v) => v == state.View.AggregationStyle)
    .property("value", (v) => v)
    .text((v) => v);
}

export function addExcludedSubAccountsSpan(
  containerSelector: string,
  account: Account,
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const container = select(containerSelector);
  container.append("label").attr("for", "excludedSubAccounts").text("Exclude");
  const aggregate = container.append("span").attr("id", "excludedSubAccounts");
  aggregate
    .selectAll("span")
    .data(state.View.ExcludeSubAccounts)
    .join("span")
    .on("click", (_, d) => {
      actions.includeSubAccount(d);
    })
    .text((v) => ` ${account.relativeName(v)}`);
}

// View Container Helpers

export const MainView = "#main section#viewContent";

export function emptyElement(selector: string) {
  (select(selector).node() as Element).replaceChildren();
}

export function renderActiveView(
  state: Readonly<AppState>,
  actions: ViewActions,
) {
  const account = state.SelectedAccount.getRootAccount();
  const selectedViews = viewsForRoot(account.name);
  const view =
    selectedViews[state.SelectedView] ?? Object.values(selectedViews)[0];
  view(state, actions);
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
