/**
 * Nested treemap Balances chart (based on https://observablehq.com/@d3/nested-treemap).
 *
 * `prepareBalancesChartModel()` builds the stratified hierarchy and converted
 * positive node values without touching the DOM; `renderBalancesChart()` lays
 * out rectangles to the container width; `updateBalancesChartTheme()` repaints
 * fills in place using `data-depth` without recomputing account balances.
 */
import { group } from "d3-array";
import {
  type HierarchyNode,
  type HierarchyRectangularNode,
  stratify,
  treemap,
} from "d3-hierarchy";
import { scaleSequential } from "d3-scale";
import { interpolateBlues } from "d3-scale-chromatic";
import { select } from "d3-selection";
import type { Account } from "./account";
import type { Amount } from "./commodity";
import { onActivateKey, renderEmptyState } from "./controls";
import type { AppState, ViewActions } from "./state";
import { getCurrentTheme, type Theme } from "./theme";
import { type AccountBalanceAndTotal, dateToString } from "./utils";
import {
  balanceDepthControl,
  type ViewCategoryOptions,
  type ViewDefinition,
} from "./viewTypes";

export type TreemapItem = {
  account: Account;
  depth: number;
  value: number;
  balance: Amount;
  total: Amount;
  title: string;
  labelParts: string[];
};

export type BalancesChartModel = {
  account: Account;
  date: Date;
  maxDepth: number;
  root: HierarchyNode<AccountBalanceAndTotal>;
  items: TreemapItem[];
};

type TreemapNode = HierarchyRectangularNode<AccountBalanceAndTotal> & {
  nodeUid?: string;
  clipUid?: string;
};

export function formatTreemapTitle(data: AccountBalanceAndTotal): string {
  return data.account.children.length > 0 && !data.balance.isZero
    ? `${data.account.fullName} ${data.total} [ ${data.balance} ]`
    : `${data.account.fullName} ${data.total}`;
}

export function formatTreemapLabelParts(
  data: AccountBalanceAndTotal,
): string[] {
  const bits = [data.account.name, data.total.toString()];
  if (data.account.children.length > 0 && !data.balance.isZero) {
    bits.push(data.balance.toString());
  }
  return bits;
}

/**
 * Builds a sequential blue scale tuned for text contrast in each theme:
 * - Light theme stays in soft pastel blues (0.08–0.50) so dark labels remain legible.
 * - Dark theme stays in deep blues (0.98–0.68) so light labels remain legible.
 */
export function treemapColorScale(maxDepth: number, theme: Theme) {
  const domainMax = Math.max(maxDepth, 1);
  return theme === "dark"
    ? scaleSequential([0, domainMax], (t) => interpolateBlues(0.98 - t * 0.3))
    : scaleSequential([0, domainMax], (t) => interpolateBlues(0.08 + t * 0.42));
}

export function prepareBalancesChartModel(
  state: Readonly<AppState>,
  options: ViewCategoryOptions = {},
): BalancesChartModel {
  const account = state.SelectedAccount;
  const negated = Boolean(options.negated);
  const date = state.EndDate;
  const balances = account.withAllChildBalances(date, {
    includeClosed: state.ShowClosedAccounts,
  });

  // Truncate parentId at `account.parent` so the selected subaccount (even
  // when nested deep in the journal) becomes the single root of the treemap.
  const root = stratify<AccountBalanceAndTotal>()
    .id(({ account: a }) => a.fullName)
    .parentId(({ account: a }) =>
      a.parent && a.parent != account.parent ? a.parent.fullName : undefined,
    )(balances)
    // Treemap area requires non-negative numbers; invert negatively-denominated
    // categories (Income/Liabilities) and clamp counter-sign balances to 0.
    .sum((a) =>
      Math.max(
        (negated ? -1 : 1) *
          account.commodity.convert(a.balance, date).toNumber(),
        0,
      ),
    );

  const depthLimit = state.View.BalanceDepth;
  const items: TreemapItem[] = root
    .descendants()
    .filter((n) => n.depth < depthLimit)
    .map((n) => ({
      account: n.data.account,
      depth: n.depth,
      value: n.value ?? 0,
      balance: n.data.balance,
      total: n.data.total,
      title: formatTreemapTitle(n.data),
      labelParts: formatTreemapLabelParts(n.data),
    }));

  const maxDepth = items.reduce((m, item) => Math.max(m, item.depth + 1), 1);

  return {
    account,
    date,
    maxDepth,
    root,
    items,
  };
}

// based on https://observablehq.com/@d3/nested-treemap
export function renderBalancesChart(
  container: HTMLElement,
  model: BalancesChartModel,
  actions: ViewActions,
): void {
  if ((model.root.value ?? 0) <= 0) {
    renderEmptyState(
      container,
      `No positive balances to chart as of ${dateToString(model.date)}.`,
    );
    return;
  }
  container.replaceChildren();
  const view = select(container);
  // Fall back to 1200px when `clientWidth` is 0 (e.g. detached/headless DOM);
  // otherwise adapt cleanly down to 360px on narrow viewports.
  const measured = container.clientWidth;
  const width = measured > 0 ? Math.max(measured, 360) : 1200;
  const height = Math.max(1600 - width * 0.67, 400);
  const tm = treemap<AccountBalanceAndTotal>()
    .size([width, height])
    .padding(4)
    .paddingTop(20);
  const nodes = tm(model.root);
  const nodesByDepth: TreemapNode[][] = Array.from(group(nodes, (d) => d.depth))
    .sort((a, b) => a[0] - b[0])
    .map((d) => d[1])
    .slice(0, model.maxDepth);

  let uidCounter = 0;

  const svg = view
    .append("svg")
    .attr("id", "chart")
    .attr("class", "treemap")
    .attr("data-max-depth", String(nodesByDepth.length))
    .attr("width", "100%")
    .attr("height", height);

  const color = treemapColorScale(nodesByDepth.length, getCurrentTheme());

  const node = svg
    .selectAll("g")
    .data(nodesByDepth)
    .join("g")
    .selectAll("g")
    .data((d) => d)
    .join("g")
    .attr("transform", (d) => `translate(${d.x0},${d.y0})`)
    .attr("tabindex", 0)
    .attr("role", "button")
    .attr("aria-label", ({ data }) => formatTreemapTitle(data))
    .on("keydown", (e: KeyboardEvent, { data }) => {
      onActivateKey(e, () => actions.selectAccount(data.account));
    });

  node.append("title").text(({ data }) => formatTreemapTitle(data));

  node
    .append("rect")
    .attr("id", (d) => {
      d.nodeUid = `node-${uidCounter++}`;
      return d.nodeUid;
    })
    .attr("data-depth", (d) => String(d.depth))
    .attr("fill", (d) => color(d.depth))
    .attr("width", (d) => d.x1 - d.x0)
    .attr("height", (d) => d.y1 - d.y0)
    .on("click", (_, { data }) => {
      actions.selectAccount(data.account);
    });

  // add a clippath to clip the text to the rectangle
  node
    .append("clipPath")
    .attr("id", (d) => {
      d.clipUid = `clip-${uidCounter++}`;
      return d.clipUid;
    })
    .append("use")
    .attr("href", (d) => `#${d.nodeUid}`);

  node
    .append("text")
    .attr("clip-path", (d) => `url(#${d.clipUid})`)
    .on("click", (_, { data }) => {
      actions.selectAccount(data.account);
    })
    .selectAll("tspan")
    .data(({ data }) => formatTreemapLabelParts(data))
    .join("tspan")
    .text((d) => d);

  const narrowBoxLimit = 150;
  // if the box is wide, put the spans on the same line
  node
    .filter((d) => d.x1 - d.x0 > narrowBoxLimit)
    .selectAll("tspan")
    .attr("dx", 10)
    .attr("y", 15);
  // if the box is narrow, put the spans on separate lines
  node
    .filter((d) => d.x1 - d.x0 <= narrowBoxLimit)
    .selectAll("tspan")
    .attr("x", 10)
    .attr("dy", 15);
}

/**
 * Repaints treemap rectangle fills in place on light/dark theme toggle using
 * the `data-depth` and `data-max-depth` attributes stamped during render.
 */
export function updateBalancesChartTheme(
  container: HTMLElement,
  theme: Theme,
): void {
  const svg = select(container).select<SVGSVGElement>("svg.treemap");
  const svgNode = svg.node();
  if (!svgNode) return;
  const maxDepth = Number(svgNode.dataset.maxDepth ?? 1);
  const color = treemapColorScale(maxDepth, theme);
  svg
    .selectAll<SVGRectElement, unknown>("rect[data-depth]")
    .attr("fill", function () {
      return color(Number(this.dataset.depth ?? 0));
    });
}

export const BalancesChartView: ViewDefinition<BalancesChartModel> = {
  id: "Balances - Chart",
  label: "Balances - Chart",
  resizable: true,
  controls: (state, actions) => [balanceDepthControl(state, actions)],
  prepare: prepareBalancesChartModel,
  render: renderBalancesChart,
  onThemeChange: updateBalancesChartTheme,
};
