/**
 * Maps top-level account categories (`Assets`, `Liabilities`, `Income`,
 * `Expenses`, `Equity`, `Unbalanced`) to their configured views and exports
 * `RegistryViewPolicy` as the single source of truth consumed by `state.ts`.
 */
import type { ControlSpec } from "./controls";
import type { AppState, ViewActions, ViewPolicy } from "./state";
import type { Theme } from "./theme";
import { AggregatedRegisterChartView } from "./viewsAggregatedRegisterChart";
import { BalancesView } from "./viewsBalances";
import { BalancesChartView } from "./viewsBalancesChart";
import { RegisterView } from "./viewsRegister";
import type { ViewCategoryOptions, ViewDefinition } from "./viewTypes";

export interface RegisteredView {
  readonly id: string;
  readonly label: string;
  readonly requireAggregation: boolean;
  readonly resizable: boolean;
  controls(state: Readonly<AppState>, actions: ViewActions): ControlSpec[];
  render(
    container: HTMLElement,
    state: Readonly<AppState>,
    actions: ViewActions,
  ): void;
  onThemeChange?(container: HTMLElement, theme: Theme): void;
}

/**
 * Binds category-specific options (such as `negated` or `aggregatedTotal`) to
 * a strongly-typed `ViewDefinition<TModel>` and erases `TModel` behind a
 * uniform `RegisteredView` interface without resorting to `any`.
 */
export function configureView<TModel>(
  view: ViewDefinition<TModel>,
  options: ViewCategoryOptions = {},
): RegisteredView {
  return {
    id: view.id,
    label: view.label,
    requireAggregation: Boolean(view.requireAggregation),
    resizable: Boolean(view.resizable),
    controls: (state, actions) => view.controls(state, actions),
    render: (container, state, actions) => {
      const model = view.prepare(state, options);
      view.render(container, model, actions);
    },
    onThemeChange: view.onThemeChange,
  };
}

function toViewMap(views: RegisteredView[]): Record<string, RegisteredView> {
  return Object.fromEntries(views.map((v) => [v.id, v]));
}

export const DefaultViews: Record<string, RegisteredView> = toViewMap([
  configureView(BalancesView),
  configureView(RegisterView),
]);

export const Views: Record<string, Record<string, RegisteredView>> = {
  Assets: toViewMap([
    configureView(BalancesView),
    configureView(RegisterView),
    configureView(BalancesChartView),
    configureView(AggregatedRegisterChartView),
  ]),
  Liabilities: toViewMap([
    configureView(BalancesView),
    configureView(RegisterView, { negated: true }),
    configureView(BalancesChartView, { negated: true }),
    configureView(AggregatedRegisterChartView, { negated: true }),
  ]),
  Income: toViewMap([
    configureView(BalancesView),
    configureView(RegisterView, { negated: true, aggregatedTotal: true }),
    configureView(BalancesChartView, { negated: true }),
    configureView(AggregatedRegisterChartView, { negated: true }),
  ]),
  Expenses: toViewMap([
    configureView(BalancesView),
    configureView(RegisterView, { aggregatedTotal: true }),
    configureView(BalancesChartView),
    configureView(AggregatedRegisterChartView),
  ]),
  Equity: DefaultViews,
  Unbalanced: DefaultViews,
};

export function viewsForRoot(rootName: string): Record<string, RegisteredView> {
  return Views[rootName] ?? DefaultViews;
}

export function resolveActiveView(state: Readonly<AppState>): RegisteredView {
  const rootName = state.SelectedAccount.getRootAccount().name;
  const available = viewsForRoot(rootName);
  return available[state.SelectedView] ?? Object.values(available)[0];
}

const allRegisteredViews = Object.values(Views).flatMap((m) =>
  Object.values(m),
);

export function viewRequiresAggregation(viewId: string): boolean {
  return allRegisteredViews.some(
    (v) => v.id === viewId && v.requireAggregation,
  );
}

export const RegistryViewPolicy: ViewPolicy = {
  availableViews(rootName: string): string[] {
    return Object.keys(viewsForRoot(rootName));
  },
  requiresAggregation: viewRequiresAggregation,
};
