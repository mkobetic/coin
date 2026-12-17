import { group } from "d3-array";
import { type HierarchyRectangularNode, stratify, treemap } from "d3-hierarchy";
import { scaleSequential } from "d3-scale";
import { interpolateBlues } from "d3-scale-chromatic";
import { select } from "d3-selection";
import type { AppState, ViewActions } from "./state";
import { isDarkTheme } from "./theme";
import type { AccountBalanceAndTotal } from "./utils";
import { addBalanceDepthInput, emptyElement, MainView } from "./views";

type TreemapNode = HierarchyRectangularNode<AccountBalanceAndTotal> & {
  nodeUid?: string;
  clipUid?: string;
};

// based on https://observablehq.com/@d3/nested-treemap
export function viewBalancesChart(
  state: Readonly<AppState>,
  actions: ViewActions,
  options?: {
    negated?: boolean; // is this negatively denominated account (e.g. Income/Liability)
  },
) {
  const containerSelector = MainView;
  const account = state.SelectedAccount;
  const opts = { negated: false }; // defaults
  Object.assign(opts, options);
  emptyElement(containerSelector);
  addBalanceDepthInput(containerSelector, state, actions);
  const date = state.EndDate;
  // build the hierarchical data structure that d3 treemap expects
  let root = stratify<AccountBalanceAndTotal>()
    .id(({ account }) => account.fullName)
    .parentId(({ account }) =>
      account.parent && account.parent != state.SelectedAccount.parent
        ? account.parent.fullName
        : undefined,
    )(
    account.withAllChildBalances(date, {
      includeClosed: state.ShowClosedAccounts,
    }),
  );
  // compute the individual node.value that drives the treemap layout
  root = root.sum((a) =>
    Math.max(
      (opts.negated ? -1 : 1) *
        account.commodity.convert(a.balance, date).toNumber(),
      0,
    ),
  );

  const view = select(containerSelector);
  const viewNode = view.node() as HTMLElement | null;
  const width = Math.max(viewNode?.clientWidth ?? 1200, 600);
  const height = Math.max(1600 - width * 0.67, 400);
  const tm = treemap<AccountBalanceAndTotal>()
    .size([width, height])
    .padding(4)
    .paddingTop(20);
  const nodes = tm(root);
  const nodesByDepth: TreemapNode[][] = Array.from(group(nodes, (d) => d.depth))
    .sort((a, b) => a[0] - b[0])
    .map((d) => d[1])
    .slice(0, state.View.BalanceDepth);

  let uidCounter = 0;

  const svg = view
    .append("svg")
    .attr("id", "chart")
    .attr("class", "treemap")
    .attr("width", "100%")
    .attr("height", height);
  // .attr("viewBox", [0, 0, width, height]);
  // .attr(
  //   "style",
  //   "max-width: 100%; height: auto; overflow: visible; font: 10px sans-serif;"
  // );

  const maxDepth = Math.max(nodesByDepth.length, 1);
  const color = isDarkTheme()
    ? scaleSequential([0, maxDepth], (t) => interpolateBlues(0.98 - t * 0.32))
    : scaleSequential([0, nodesByDepth.length * 1.5], interpolateBlues);

  const node = svg
    .selectAll("g")
    .data(nodesByDepth)
    .join("g")
    .selectAll("g")
    .data((d) => d)
    .join("g")
    .attr("transform", (d) => `translate(${d.x0},${d.y0})`);

  node
    .append("title")
    .text(({ data }) =>
      data.account.children.length > 0 && !data.balance.isZero
        ? `${data.account.fullName} ${data.total} [ ${data.balance} ]`
        : `${data.account.fullName} ${data.total}`,
    );

  node
    .append("rect")
    .attr("id", (d) => {
      d.nodeUid = `node-${uidCounter++}`;
      return d.nodeUid;
    })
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
    .data(({ data }) => {
      const bits = [data.account.name, data.total.toString()];
      if (data.account.children.length > 0 && !data.balance.isZero)
        bits.push(data.balance.toString());
      return bits;
    })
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
