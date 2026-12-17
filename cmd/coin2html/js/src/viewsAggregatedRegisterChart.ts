import { axisLeft, axisTop } from "d3-axis";
import { scaleLinear, scaleOrdinal, scaleTime } from "d3-scale";
import { schemeCategory10 } from "d3-scale-chromatic";
import { select } from "d3-selection";
import type { TimeInterval } from "d3-time";
import type { Account } from "./account";
import type { AppState, ViewActions } from "./state";
import {
  Aggregation,
  AggregationStyle,
  groupByWithSubAccounts,
  type PostingGroup,
  shortenAccountName,
} from "./utils";
import {
  addAggregateInput,
  addAggregationStyleInput,
  addExcludedSubAccountsSpan,
  addSubAccountMaxInput,
  emptyElement,
  MainView,
} from "./views";

type StackedBarSegment = {
  group: PostingGroup;
  account?: Account;
  offset: number;
  width: number;
};

type StackedBarSeries = {
  account?: Account;
  segments: StackedBarSegment[];
};

export function viewAggregatedRegisterChart(
  state: Readonly<AppState>,
  actions: ViewActions,
  options?: {
    negated?: boolean; // is this negatively denominated account (e.g. Income/Liability)
    exclude?: Account[];
  },
) {
  const containerSelector = MainView;
  const account = state.SelectedAccount;
  const opts = { negated: false, exclude: state.View.ExcludeSubAccounts }; // defaults
  Object.assign(opts, options);
  // clear out the container
  emptyElement(containerSelector);
  addAggregateInput(containerSelector, state, actions, {
    includeNone: false,
  });
  addAggregationStyleInput(containerSelector, state, actions);
  addSubAccountMaxInput(containerSelector, state, actions);
  addExcludedSubAccountsSpan(containerSelector, account, state, actions);

  const groupKey = Aggregation[state.View.Aggregate] as TimeInterval;
  const dates = groupKey.range(state.StartDate, state.EndDate);
  const maxAccounts = state.View.AggregatedSubAccountMax;
  const accountGroups = groupByWithSubAccounts(
    account,
    groupKey,
    maxAccounts,
    state.StartDate,
    state.EndDate,
    { ...opts, includeClosed: state.ShowClosedAccounts },
  );
  const maxLabelLength = Math.round(180 / state.View.AggregatedSubAccountMax);
  const labelFromAccount = (a: Account | undefined) =>
    a ? shortenAccountName(account.relativeName(a), maxLabelLength) : "Other";
  const labels = accountGroups.map((gs) => labelFromAccount(gs.account));
  // compute offsets for each group left to right
  // and max width for the x domain
  let max = 0;
  const amountFromGroup = (group: PostingGroup) =>
    state.View.AggregationStyle == AggregationStyle.Flows
      ? group.sum
      : group.balance;
  const widthFromGroup = (group: PostingGroup) => {
    let width = Math.trunc(
      account.commodity.convert(amountFromGroup(group), group.date).toNumber(),
    );
    if (opts.negated) width = -width;
    return Math.max(width, 0);
  };
  const series: StackedBarSeries[] = accountGroups.map((gs) => ({
    account: gs.account,
    segments: [],
  }));
  dates.forEach((_, i) => {
    let offset = 0;
    accountGroups.forEach((gs, seriesIdx) => {
      const group = gs.groups[i];
      const width = widthFromGroup(group);
      series[seriesIdx].segments.push({
        group,
        account: gs.account,
        offset,
        width,
      });
      offset += width;
    });
    max = Math.max(max, offset);
  });

  const rowHeight = 15;
  const margin = { top: 3 * rowHeight, right: 50, bottom: 50, left: 100 };
  const plotHeight = Math.max(dates.length, 1) * rowHeight;
  const svgHeight = plotHeight + margin.top + margin.bottom;
  const textOffset = (rowHeight * 3) / 4;

  const svg = select(containerSelector)
    .append("svg")
    .attr("id", "chart")
    .attr("width", "100%")
    .attr("height", svgHeight);

  const width =
    Math.max(Math.floor(svg.property("width")?.baseVal.value), 800) -
    margin.left -
    margin.right;

  const chart = svg
    .append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`);

  const x = scaleLinear([0, max], [0, width]).nice();
  const y = scaleTime([state.StartDate, state.EndDate], [0, plotHeight]);
  const z = scaleOrdinal(
    accountGroups.map((_, i) => i),
    schemeCategory10,
  );
  const xAxis = axisTop(x);
  const yAxis = axisLeft(y).ticks(groupKey, "%Y/%m/%d");

  // bar layers
  const layer = chart
    .selectAll(".layer")
    .data(series)
    .join("g")
    .attr("class", "layer")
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
    .text(
      (d) => `${d.account?.fullName ?? "Other"} ${amountFromGroup(d.group)}`,
    );

  // bar text
  layer
    .selectAll("text")
    .data((d) => d.segments)
    .join("text")
    .text((d) => {
      const v = d.width;
      const w = (Math.log10(v) + 1) * 8;
      return v > 0 && x(v) > w ? v : "";
    })
    .attr("x", (d) => x(d.offset + d.width) - 4)
    .attr("y", (d) => y(d.group.date) + textOffset);

  // axis
  chart.append("g").attr("class", "axis axis--x").call(xAxis);
  chart.append("g").attr("class", "axis axis--y").call(yAxis);

  const legend = svg
    .selectAll(".legend")
    .data(accountGroups.map((gs) => gs.account))
    .join("g")
    .attr("class", "legend")
    .attr("transform", `translate(${margin.left},0)`);

  const w = labels.length > 0 ? x.range()[1] / labels.length : 0;

  legend
    .append("rect")
    .attr("x", (_, i) => w * i)
    .attr("y", 0)
    .attr("width", w)
    .attr("height", rowHeight - 1)
    .style("fill", (_, i) => z(i));

  legend
    .append("text")
    .text((a) => labelFromAccount(a))
    .attr("x", (_, i) => w * i + 10)
    .attr("y", textOffset)
    .on("click", (_, d) => {
      if (!d) return;
      actions.excludeSubAccount(d);
    });
}
