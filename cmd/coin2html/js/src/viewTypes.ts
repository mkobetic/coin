/**
 * Shared view contract (`ViewDefinition`) and reusable view-option control
 * factories.
 *
 * Splitting each view into `controls()` (toolbar spec), `prepare()` (pure,
 * DOM-free view-model computation tested in `node:test`), `render()` (thin D3
 * DOM/SVG renderer), and optional `onThemeChange()` (cheap CSS/fill repaint)
 * keeps accounting logic testable without a browser and avoids redundant
 * recomputation on theme toggles.
 */
import type { Account } from "./account";
import type { ControlSpec } from "./controls";
import type { AppState, ViewActions } from "./state";
import type { Theme } from "./theme";
import { Aggregation, AggregationStyle } from "./utils";

export type ViewCategoryOptions = {
  negated?: boolean;
  aggregatedTotal?: boolean;
};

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

export function balanceDepthControl(
  state: Readonly<AppState>,
  actions: ViewActions,
): ControlSpec {
  return {
    kind: "number",
    id: "balanceDepth",
    label: "Depth",
    value: state.View.BalanceDepth,
    min: 1,
    onChange: (value) => actions.setViewOption({ BalanceDepth: value }),
  };
}

export function aggregateControl(
  state: Readonly<AppState>,
  actions: ViewActions,
  includeNone = true,
): ControlSpec {
  return {
    kind: "select",
    id: "aggregate",
    label: "Aggregate",
    value: state.View.Aggregate,
    options: Object.keys(Aggregation).filter((k) => includeNone || k != "None"),
    onChange: (value) =>
      actions.setViewOption({ Aggregate: value as keyof typeof Aggregation }),
  };
}

export function aggregationStyleControl(
  state: Readonly<AppState>,
  actions: ViewActions,
): ControlSpec {
  return {
    kind: "select",
    id: "aggregationStyle",
    ariaLabel: "Aggregation style",
    value: state.View.AggregationStyle,
    options: Object.keys(AggregationStyle),
    onChange: (value) =>
      actions.setViewOption({ AggregationStyle: value as AggregationStyle }),
  };
}

export function subAccountMaxControl(
  state: Readonly<AppState>,
  actions: ViewActions,
): ControlSpec {
  return {
    kind: "number",
    id: "subAccountMax",
    label: "SubAccount Max",
    value: state.View.AggregatedSubAccountMax,
    min: 1,
    onChange: (value) =>
      actions.setViewOption({ AggregatedSubAccountMax: value }),
  };
}

export function excludedSubAccountsControl(
  account: Account,
  state: Readonly<AppState>,
  actions: ViewActions,
): ControlSpec {
  const byName = new Map(
    state.View.ExcludeSubAccounts.map((acc) => [acc.fullName, acc]),
  );
  return {
    kind: "chips",
    id: "excludedSubAccounts",
    label: "Exclude",
    items: state.View.ExcludeSubAccounts.map((acc) => ({
      key: acc.fullName,
      label: account.relativeName(acc),
    })),
    onRemove: (key) => {
      const acc = byName.get(key);
      if (acc) actions.includeSubAccount(acc);
    },
  };
}
