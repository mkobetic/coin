/**
 * Stacked horizontal bar chart for period-aggregated subaccounts.
 *
 * `prepareAggregatedChartModel()` computes cumulative x-offsets (`offset`) and
 * bar lengths (`width`) in pure data structs without mutating `PostingGroup`;
 * `updateAggregatedChartTheme()` recolors layers, legend swatches, and
 * contrast-matched labels in place via `data-series-index` on theme changes.
 */
import { axisLeft, axisTop } from "d3-axis";
import { scaleLinear, scaleOrdinal, scaleTime } from "d3-scale";
import { schemeCategory10, schemeTableau10 } from "d3-scale-chromatic";
import { select } from "d3-selection";
import type { TimeInterval } from "d3-time";
import type { Account } from "./account";
import { onActivateKey, renderEmptyState } from "./controls";
import type { AppState, ViewActions } from "./state";
import { getCurrentTheme, type Theme } from "./theme";
import {
  Aggregation,
  balanceOrSum,
  groupByWithSubAccounts,
  type PostingGroup,
  shortenAccountName,
} from "./utils";
import {
  aggregateControl,
  aggregationStyleControl,
  excludedSubAccountsControl,
  subAccountMaxControl,
  type ViewCategoryOptions,
  type ViewDefinition,
} from "./viewTypes";

export type StackedBarSegment = {
  group: PostingGroup;
  account?: Account;
  offset: number;
  width: number;
  amountText: string;
  title: string;
};

export type StackedBarSeries = {
  account?: Account;
  label: string;
  segments: StackedBarSegment[];
};

export type AggregatedChartModel = {
  account: Account;
  groupKey: TimeInterval;
  startDate: Date;
  endDate: Date;
  dates: Date[];
  series: StackedBarSeries[];
  maxValue: number;
};

export function chartPalette(theme: Theme): readonly string[] {
  return theme === "dark" ? schemeTableau10 : schemeCategory10;
}

/**
 * Picks dark or light label ink based on perceived luminance (BT.601) of a hex
 * bar/swatch fill so overlaid numbers and legend labels stay readable on bright
 * series colors (such as yellow-green or cyan).
 */
export function contrastTextColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = Number.parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#1f242b" : "#ffffff";
}

export function prepareAggregatedChartModel(
  state: Readonly<AppState>,
  options: ViewCategoryOptions = {},
): AggregatedChartModel {
  const account = state.SelectedAccount;
  const negated = Boolean(options.negated);
  const groupKey = Aggregation[state.View.Aggregate] as TimeInterval;
  const dates = groupKey.range(state.StartDate, state.EndDate);
  const maxAccounts = state.View.AggregatedSubAccountMax;
  const accountGroups = groupByWithSubAccounts(
    account,
    groupKey,
    maxAccounts,
    state.StartDate,
    state.EndDate,
    {
      negated,
      exclude: state.View.ExcludeSubAccounts,
      includeClosed: state.ShowClosedAccounts,
    },
  );

  const maxLabelLength = Math.round(180 / maxAccounts);
  const labelFromAccount = (a: Account | undefined) =>
    a ? shortenAccountName(account.relativeName(a), maxLabelLength) : "Other";
  const style = state.View.AggregationStyle;

  const series: StackedBarSeries[] = accountGroups.map((gs) => ({
    account: gs.account,
    label: labelFromAccount(gs.account),
    segments: [],
  }));

  // Compute horizontal stacking offsets left-to-right for each time bucket.
  // Negative amounts (after applying `negated` for Income/Liabilities) clamp
  // to 0 because stacked bar lengths cannot be negative.
  let maxValue = 0;
  dates.forEach((_, i) => {
    let offset = 0;
    accountGroups.forEach((gs, seriesIdx) => {
      const group = gs.groups[i];
      const amount = balanceOrSum(group, style);
      let width = Math.trunc(
        account.commodity.convert(amount, group.date).toNumber(),
      );
      if (negated) width = -width;
      width = Math.max(width, 0);
      const amountText = amount.toString();
      series[seriesIdx].segments.push({
        group,
        account: gs.account,
        offset,
        width,
        amountText,
        title: `${gs.account?.fullName ?? "Other"} ${amountText}`,
      });
      offset += width;
    });
    maxValue = Math.max(maxValue, offset);
  });

  return {
    account,
    groupKey,
    startDate: state.StartDate,
    endDate: state.EndDate,
    dates,
    series,
    maxValue,
  };
}

export function renderAggregatedChart(
  container: HTMLElement,
  model: AggregatedChartModel,
  actions: ViewActions,
): void {
  if (
    model.series.length === 0 ||
    model.dates.length === 0 ||
    model.maxValue <= 0
  ) {
    renderEmptyState(
      container,
      "No positive aggregated data to chart in the selected date range.",
    );
    return;
  }
  container.replaceChildren();
  const rowHeight = 15;
  const margin = { top: 3 * rowHeight, right: 50, bottom: 50, left: 100 };
  const plotHeight = Math.max(model.dates.length, 1) * rowHeight;
  const svgHeight = plotHeight + margin.top + margin.bottom;
  const textOffset = (rowHeight * 3) / 4;

  const svg = select(container)
    .append("svg")
    .attr("id", "chart")
    .attr("class", "stacked-bars")
    .attr("data-series-count", String(model.series.length))
    .attr("width", "100%")
    .attr("height", svgHeight);

  const measured =
    Math.floor(svg.property("width")?.baseVal.value || 0) ||
    container.clientWidth;
  const outerWidth = measured > 0 ? Math.max(measured, 360) : 800;
  const width = Math.max(outerWidth - margin.left - margin.right, 160);

  const chart = svg
    .append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`);

  const x = scaleLinear([0, model.maxValue], [0, width]).nice();
  const y = scaleTime([model.startDate, model.endDate], [0, plotHeight]);
  // Pass discrete series indices (not a `[0, max]` numeric extent) because
  // `scaleOrdinal` maps each distinct domain element to the next palette color.
  const z = scaleOrdinal(
    model.series.map((_, i) => i),
    chartPalette(getCurrentTheme()),
  );
  const xAxis = axisTop(x);
  const yAxis = axisLeft(y).ticks(model.groupKey, "%Y/%m/%d");

  // bar layers
  const layer = chart
    .selectAll(".layer")
    .data(model.series)
    .join("g")
    .attr("class", "layer")
    .attr("data-series-index", (_, i) => String(i))
    .style("fill", (_, i) => z(i));

  // bars
  layer
    .selectAll("rect")
    .data((d) => d.segments)
    .join("rect")
    .attr("y", (d) => y(d.group.date))
    .attr("x", (d) => x(d.offset))
    .attr("width", (d) => x(d.width))
    .attr("height", rowHeight - 1)
    .on("click", (_, d) => actions.openDetails(d.group, !d.account))
    .append("title")
    .text((d) => d.title);

  // bar text
  layer
    .selectAll("text")
    .data((d, seriesIdx) =>
      d.segments.map((seg) => ({ seg, color: z(seriesIdx) })),
    )
    .join("text")
    .style("fill", ({ color }) => contrastTextColor(color))
    .text(({ seg }) => {
      const v = seg.width;
      const w = (Math.log10(v) + 1) * 8;
      return v > 0 && x(v) > w ? v : "";
    })
    .attr("x", ({ seg }) => x(seg.offset + seg.width) - 4)
    .attr("y", ({ seg }) => y(seg.group.date) + textOffset);

  // axes
  chart.append("g").attr("class", "axis axis--x").call(xAxis);
  chart.append("g").attr("class", "axis axis--y").call(yAxis);

  const legend = svg
    .selectAll(".legend")
    .data(model.series)
    .join("g")
    .attr("class", "legend")
    .attr("data-series-index", (_, i) => String(i))
    .attr("transform", `translate(${margin.left},0)`);

  const w = model.series.length > 0 ? x.range()[1] / model.series.length : 0;

  legend
    .append("rect")
    .attr("x", (_, i) => w * i)
    .attr("y", 0)
    .attr("width", w)
    .attr("height", rowHeight - 1)
    .style("fill", (_, i) => z(i));

  legend
    .append("text")
    .style("fill", (_, i) => contrastTextColor(z(i)))
    .attr("tabindex", (s) => (s.account ? 0 : null))
    .attr("role", (s) => (s.account ? "button" : null))
    .text((s) => s.label)
    .attr("x", (_, i) => w * i + 10)
    .attr("y", textOffset)
    .on("click", (_, s) => {
      if (s.account) actions.excludeSubAccount(s.account);
    })
    .on("keydown", (e: KeyboardEvent, s) => {
      if (s.account) {
        const acc = s.account;
        onActivateKey(e, () => actions.excludeSubAccount(acc));
      }
    })
    .append("title")
    .text((s) =>
      s.account ? `Click to exclude ${s.account.fullName}` : "Other",
    );
}

/**
 * Updates bar, legend, and contrast-matched text fills in place on theme
 * toggle without re-aggregating postings or rebuilding the SVG geometry.
 */
export function updateAggregatedChartTheme(
  container: HTMLElement,
  theme: Theme,
): void {
  const svg = select(container).select<SVGSVGElement>("svg.stacked-bars");
  const svgNode = svg.node();
  if (!svgNode) return;
  const count = Number(svgNode.dataset.seriesCount ?? 0);
  const z = scaleOrdinal(
    Array.from({ length: count }, (_, i) => i),
    chartPalette(theme),
  );
  svg
    .selectAll<SVGGElement, unknown>(".layer[data-series-index]")
    .each(function () {
      const idx = Number(this.dataset.seriesIndex ?? 0);
      const fill = z(idx);
      const textFill = contrastTextColor(fill);
      select(this).style("fill", fill);
      select(this).selectAll("text").style("fill", textFill);
    });
  svg
    .selectAll<SVGGElement, unknown>(".legend[data-series-index]")
    .each(function () {
      const idx = Number(this.dataset.seriesIndex ?? 0);
      const fill = z(idx);
      const textFill = contrastTextColor(fill);
      select(this).selectAll("rect").style("fill", fill);
      select(this).selectAll("text").style("fill", textFill);
    });
}

export const AggregatedRegisterChartView: ViewDefinition<AggregatedChartModel> =
  {
    id: "Aggregated Register - Chart",
    label: "Aggregated Register - Chart",
    requireAggregation: true,
    resizable: true,
    controls: (state, actions) => [
      aggregateControl(state, actions, false),
      aggregationStyleControl(state, actions),
      subAccountMaxControl(state, actions),
      excludedSubAccountsControl(state.SelectedAccount, state, actions),
    ],
    prepare: prepareAggregatedChartModel,
    render: renderAggregatedChart,
    onThemeChange: updateAggregatedChartTheme,
  };
