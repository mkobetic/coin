import { select } from "d3-selection";
import type { TimeInterval } from "d3-time";
import type { Account, Posting } from "./account";
import { Amount } from "./commodity";
import type { AppState, ViewActions } from "./state";
import {
  Aggregation,
  balanceOrSum,
  dateToString,
  groupBy,
  groupByWithSubAccounts,
  type PostingGroup,
  shortenAccountName,
  trimToDateRange,
} from "./utils";
import {
  addAggregateInput,
  addAggregationStyleInput,
  addExcludedSubAccountsSpan,
  addIncludeNotesInput,
  addIncludeSubAccountsInput,
  addShowLocationInput,
  addSubAccountMaxInput,
  addTableWithHeader,
  emptyElement,
  MainView,
} from "./views";

export function viewRegister(
  state: Readonly<AppState>,
  actions: ViewActions,
  options?: {
    negated?: boolean; // is this negatively denominated account (e.g. Income/Liability)
    aggregatedTotal?: boolean; // include cumulative total in aggregated register
  },
) {
  const containerSelector = MainView;
  const account = state.SelectedAccount;
  const opts = {
    negated: false,
    aggregatedTotal: false,
    exclude: state.View.ExcludeSubAccounts,
  };
  Object.assign(opts, options);
  // clear out the container
  emptyElement(containerSelector);
  addIncludeSubAccountsInput(containerSelector, state, actions);
  addAggregateInput(containerSelector, state, actions);
  if (state.View.Aggregate == "None") {
    addIncludeNotesInput(containerSelector, state, actions);
    addShowLocationInput(containerSelector, state, actions);
  } else {
    addAggregationStyleInput(containerSelector, state, actions);
    if (state.View.ShowSubAccounts) {
      addSubAccountMaxInput(containerSelector, state, actions);
      addExcludedSubAccountsSpan(containerSelector, account, state, actions);
    }
  }
  const groupKey = Aggregation[state.View.Aggregate];
  if (groupKey) {
    if (state.View.ShowSubAccounts)
      viewRegisterAggregatedWithSubAccounts(
        containerSelector,
        groupKey,
        account,
        state,
        actions,
        opts,
      );
    else
      viewRegisterAggregated(
        containerSelector,
        groupKey,
        account,
        state,
        actions,
        opts,
      );
  } else {
    if (state.View.ShowSubAccounts)
      viewRegisterFullWithSubAccounts(containerSelector, account, state, opts);
    else viewRegisterFull(containerSelector, account, state, opts);
  }
}

function viewRegisterAggregated(
  containerSelector: string,
  groupKey: TimeInterval,
  account: Account,
  state: Readonly<AppState>,
  actions: ViewActions,
  options: {
    negated: boolean;
    aggregatedTotal: boolean;
  },
) {
  const labels = ["Date", "Amount"];
  if (options.aggregatedTotal) labels.push("Cum.Total");
  const table = addTableWithHeader(containerSelector, labels);
  const data = groupBy(
    trimToDateRange(account.postings, state.StartDate, state.EndDate),
    groupKey,
    (p) => p.transaction.posted,
    account.commodity,
    state.StartDate,
    state.EndDate,
  );
  const style = state.View.AggregationStyle;
  table
    .append("tbody")
    .selectAll("tr")
    .data(data)
    .join("tr")
    .classed("even", (_, i) => i % 2 == 0)
    .selectAll("td")
    .data((g) => {
      const row: [PostingGroup, (g: PostingGroup) => string, string][] = [
        [g, (g) => dateToString(g.date), "date"],
        [g, (g) => balanceOrSum(g, style).toString(), "amount"],
      ];
      if (options.aggregatedTotal)
        row.push([g, (g) => g.total.toString(), "amount"]);
      return row;
    })
    .join("td")
    .classed("amount", ([, , c]) => c == "amount")
    .text(([g, v]) => v(g))
    .on("click", (_, [g]) => actions.openDetails(g));
}

function viewRegisterAggregatedWithSubAccounts(
  containerSelector: string,
  groupKey: TimeInterval,
  account: Account,
  state: Readonly<AppState>,
  actions: ViewActions,
  options: {
    negated: boolean;
    aggregatedTotal: boolean;
    exclude: Account[];
  },
) {
  const dates = groupKey.range(state.StartDate, state.EndDate);
  const groups = groupByWithSubAccounts(
    account,
    groupKey,
    state.View.AggregatedSubAccountMax,
    state.StartDate,
    state.EndDate,
    { ...options, includeClosed: state.ShowClosedAccounts },
  );
  // convert the vertical groups into horizontal row data
  const total = new Amount(0, account.commodity);
  const data = dates.map((date, i) => {
    const balance = new Amount(0, account.commodity);
    const sum = new Amount(0, account.commodity);
    const postings: Posting[] = [];
    const row = groups.map((gs) => {
      const g = gs.groups[i];
      if (g.date.getTime() != date.getTime())
        throw new Error("date mismatch transposing groups");
      postings.push(...g.postings);
      sum.addIn(g.sum, g.date);
      balance.addIn(g.balance, g.date);
      return g;
    });
    total.addIn(sum, date);
    row.push({
      date: date,
      postings,
      sum,
      total: Amount.clone(total),
      balance,
    });
    return row;
  });
  const table = select(containerSelector)
    .append("table")
    .classed("data-table", true);
  const header = table.append("thead").append("tr");
  const maxLabelLength = Math.round(150 / state.View.AggregatedSubAccountMax);
  header
    .selectAll("th")
    .data(groups.map((g) => g.account))
    .join("th")
    .on("click", (_, d) => {
      if (!d) return;
      actions.excludeSubAccount(d);
    })
    .text((a?: Account) =>
      a ? shortenAccountName(account.relativeName(a), maxLabelLength) : "Other",
    );
  header.insert("th", ":first-child").text("Date");
  header.append("th").text("Total");
  if (options.aggregatedTotal) header.append("th").text("Cum.Total");
  const style = state.View.AggregationStyle;
  table
    .append("tbody")
    .selectAll("tr")
    .data(data)
    .join("tr")
    .classed("even", (_, i) => i % 2 == 0)
    .selectAll("td")
    .data((row) => {
      const total = row[row.length - 1];
      const columns: [PostingGroup, (g: PostingGroup) => string, string][] =
        row.map((g) => [g, (g) => balanceOrSum(g, style).toString(), "amount"]);
      // prepend date
      columns.unshift([row[0], (g) => dateToString(g.date), "date"]);
      // append cumulative total
      if (options.aggregatedTotal)
        columns.push([total, (g) => g.total.toString(), "amount"]);
      return columns;
    })
    .join("td")
    .classed("amount", ([, , c]) => c == "amount")
    .text(([g, v]) => v(g))
    .on("click", (_, [g]) => actions.openDetails(g, true));
}

function viewRegisterFull(
  containerSelector: string,
  account: Account,
  state: Readonly<AppState>,
  options: {
    negated: boolean;
  },
) {
  const data = trimToDateRange(
    account.postings,
    state.StartDate,
    state.EndDate,
  );
  renderPostings(account, data, containerSelector, {
    ...options,
    showLocation: state.View.ShowLocation,
    showNotes: state.View.ShowNotes,
  });
}

export function renderPostings(
  account: Account,
  data: Posting[],
  containerSelector: string,
  optionOverrides: {
    negated: boolean;
    showLocation?: boolean;
    showNotes?: boolean;
  },
) {
  const options = {
    negated: false,
    showLocation: false,
    showNotes: false,
  };
  Object.assign(options, optionOverrides);
  const labels = [
    "Date",
    "Description",
    "Account",
    "Amount",
    "Balance",
    "Cum.Total",
  ];
  if (options.showLocation) labels.push("Location");
  const table = addTableWithHeader(containerSelector, labels);
  const total = new Amount(0, account.commodity);

  const tbody = table.append("tbody");
  data.forEach((p, i) => {
    total.addIn(p.quantity, p.transaction.posted);
    const values = [
      [dateToString(p.transaction.posted), "date"],
      [p.transaction.description, "text"],
      [p.transaction.other(p).account, "account"],
      [p.quantity, "amount"],
      [p.balance, "amount"],
      [Amount.clone(total), "amount"],
    ];
    if (options.showLocation)
      values.push([p.transaction.location ?? "", "text"]);
    const even = i % 2 == 0;
    tbody
      .append("tr")
      .classed("even", even)
      .selectAll("td")
      .data(values)
      .join("td")
      .classed("amount", ([, c]) => c == "amount")
      .attr("rowspan", (_, colIdx) =>
        colIdx == 0 && options.showNotes ? 2 : null,
      )
      .text(([v]) => v.toString());
    if (options.showNotes) {
      tbody
        .append("tr")
        .classed("even", even)
        .append("td")
        .attr("colspan", labels.length - 1)
        .text(p.transaction.notes ? p.transaction.notes.join("; ") : "");
    }
  });
}

function viewRegisterFullWithSubAccounts(
  containerSelector: string,
  account: Account,
  state: Readonly<AppState>,
  options: {
    negated: boolean;
    exclude: Account[];
  },
) {
  const data = account.withAllChildPostings(state.StartDate, state.EndDate, {
    exclude: options.exclude,
    includeClosed: state.ShowClosedAccounts,
  });
  renderPostingsWithSubAccounts(account, data, containerSelector, {
    ...options,
    showLocation: state.View.ShowLocation,
    showNotes: state.View.ShowNotes,
  });
}

export function renderPostingsWithSubAccounts(
  account: Account,
  data: Posting[],
  containerSelector: string,
  optionOverrides: {
    negated: boolean;
    showLocation?: boolean;
    showNotes?: boolean;
  },
) {
  const options = {
    showLocation: false,
    showNotes: false,
  };
  Object.assign(options, optionOverrides);
  const labels = [
    "Date",
    "Description",
    "SubAccount",
    "Account",
    "Amount",
    "Cum.Total",
  ];
  if (options.showLocation) labels.push("Location");
  const table = addTableWithHeader(containerSelector, labels);
  const total = new Amount(0, account.commodity);
  const tbody = table.append("tbody");
  data.forEach((p, i) => {
    total.addIn(p.quantity, p.transaction.posted);
    const values = [
      [dateToString(p.transaction.posted), "date"],
      [p.transaction.description, "text"],
      [shortenAccountName(account.relativeName(p.account), 30), "account"],
      [p.transaction.other(p).account, "account"],
      [p.quantity, "amount"],
      [Amount.clone(total), "amount"],
    ];
    if (options.showLocation)
      values.push([p.transaction.location ?? "", "text"]);
    const even = i % 2 == 0;
    tbody
      .append("tr")
      .classed("even", even)
      .selectAll("td")
      .data(values)
      .join("td")
      .classed("amount", ([, c]) => c == "amount")
      .attr("rowspan", (_, colIdx) =>
        colIdx == 0 && options.showNotes ? 2 : null,
      )
      .text(([v]) => v.toString());
    if (options.showNotes) {
      tbody
        .append("tr")
        .classed("even", even)
        .append("td")
        .attr("colspan", labels.length - 1)
        .text(p.transaction.notes ? p.transaction.notes.join("; ") : "");
    }
  });
}
