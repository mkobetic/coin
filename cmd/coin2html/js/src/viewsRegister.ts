/**
 * Tabular Register view supporting four modes driven by `Aggregate` and
 * `ShowSubAccounts`:
 *   1. Full postings for a single account
 *   2. Full postings across an account subtree (`SubAccount` replaces `Balance`)
 *   3. Period-aggregated flows/balances for a single account
 *   4. Period-aggregated flows/balances transposed across top-N subaccounts + Other
 *
 * `preparePostingTableModel()` and `renderPostingTable()` are also shared with
 * `details.ts` to render the top-20 postings modal with the same column layout.
 */
import { select } from "d3-selection";
import type { TimeInterval } from "d3-time";
import type { Account, Posting } from "./account";
import { Amount } from "./commodity";
import {
  type ControlSpec,
  createDataTable,
  onActivateKey,
  renderEmptyState,
} from "./controls";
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
  aggregateControl,
  aggregationStyleControl,
  excludedSubAccountsControl,
  subAccountMaxControl,
  type ViewCategoryOptions,
  type ViewDefinition,
} from "./viewTypes";

export type TableCell = {
  text: string;
  isAmount: boolean;
};

export type PostingTableRow = {
  posting: Posting;
  cells: TableCell[];
  notes: string | null;
};

export type PostingTableModel = {
  mode: "full";
  account: Account;
  showSubAccounts: boolean;
  showNotes: boolean;
  showLocation: boolean;
  columns: string[];
  rows: PostingTableRow[];
};

export type AggregatedCell = {
  group: PostingGroup;
  text: string;
  isAmount: boolean;
};

export type AggregatedRegisterModel = {
  mode: "aggregated";
  account: Account;
  aggregatedTotal: boolean;
  columns: string[];
  rows: AggregatedCell[][];
};

export type SubAccountHeader = {
  account?: Account;
  label: string;
};

export type AggregatedSubAccountsRegisterModel = {
  mode: "aggregated-subaccounts";
  account: Account;
  aggregatedTotal: boolean;
  subAccountHeaders: SubAccountHeader[];
  rows: AggregatedCell[][];
};

export type RegisterModel =
  | PostingTableModel
  | AggregatedRegisterModel
  | AggregatedSubAccountsRegisterModel;

export function preparePostingTableModel(
  account: Account,
  postings: Posting[],
  options: {
    showSubAccounts?: boolean;
    showLocation?: boolean;
    showNotes?: boolean;
  } = {},
): PostingTableModel {
  const showSubAccounts = Boolean(options.showSubAccounts);
  const showLocation = Boolean(options.showLocation);
  const showNotes = Boolean(options.showNotes);

  const columns = showSubAccounts
    ? ["Date", "Description", "SubAccount", "Account", "Amount", "Cum.Total"]
    : ["Date", "Description", "Account", "Amount", "Balance", "Cum.Total"];
  if (showLocation) columns.push("Location");

  const total = new Amount(0, account.commodity);
  const rows: PostingTableRow[] = postings.map((p) => {
    total.addIn(p.quantity, p.transaction.posted);
    const cells: TableCell[] = showSubAccounts
      ? [
          { text: dateToString(p.transaction.posted), isAmount: false },
          { text: p.transaction.description, isAmount: false },
          {
            text: shortenAccountName(account.relativeName(p.account), 30),
            isAmount: false,
          },
          { text: p.transaction.other(p).account.toString(), isAmount: false },
          { text: p.quantity.toString(), isAmount: true },
          { text: Amount.clone(total).toString(), isAmount: true },
        ]
      : [
          { text: dateToString(p.transaction.posted), isAmount: false },
          { text: p.transaction.description, isAmount: false },
          { text: p.transaction.other(p).account.toString(), isAmount: false },
          { text: p.quantity.toString(), isAmount: true },
          { text: p.balance.toString(), isAmount: true },
          { text: Amount.clone(total).toString(), isAmount: true },
        ];
    if (showLocation) {
      cells.push({ text: p.transaction.location ?? "", isAmount: false });
    }
    return {
      posting: p,
      cells,
      notes: showNotes
        ? p.transaction.notes
          ? p.transaction.notes.join("; ")
          : ""
        : null,
    };
  });

  return {
    mode: "full",
    account,
    showSubAccounts,
    showNotes,
    showLocation,
    columns,
    rows,
  };
}

export function renderPostingTable(
  container: HTMLElement,
  model: PostingTableModel,
): void {
  const table = createDataTable(container, model.columns);
  const tbody = table.append("tbody");
  model.rows.forEach((row, i) => {
    const even = i % 2 == 0;
    // When Show Notes is enabled, emit the note row immediately after its data
    // row in a single pass, with Date spanning both rows (`rowspan=2`) and the
    // note spanning the remaining columns (`columns.length - 1`).
    tbody
      .append("tr")
      .classed("even", even)
      .selectAll("td")
      .data(row.cells)
      .join("td")
      .classed("amount", (cell) => cell.isAmount)
      .attr("rowspan", (_, colIdx) =>
        colIdx == 0 && model.showNotes ? 2 : null,
      )
      .text((cell) => cell.text);
    if (model.showNotes) {
      tbody
        .append("tr")
        .classed("even", even)
        .append("td")
        .attr("colspan", model.columns.length - 1)
        .text(row.notes ?? "");
    }
  });
}

function prepareAggregatedModel(
  groupKey: TimeInterval,
  account: Account,
  state: Readonly<AppState>,
  aggregatedTotal: boolean,
): AggregatedRegisterModel {
  const columns = ["Date", "Amount"];
  if (aggregatedTotal) columns.push("Cum.Total");
  const data = groupBy(
    trimToDateRange(account.postings, state.StartDate, state.EndDate),
    groupKey,
    (p) => p.transaction.posted,
    account.commodity,
    state.StartDate,
    state.EndDate,
  );
  const style = state.View.AggregationStyle;
  const rows = data.map((g) => {
    const cells: AggregatedCell[] = [
      { group: g, text: dateToString(g.date), isAmount: false },
      { group: g, text: balanceOrSum(g, style).toString(), isAmount: true },
    ];
    if (aggregatedTotal) {
      cells.push({ group: g, text: g.total.toString(), isAmount: true });
    }
    return cells;
  });
  return {
    mode: "aggregated",
    account,
    aggregatedTotal,
    columns,
    rows,
  };
}

/**
 * Transposes column-oriented `AccountPostingGroups` (one time-series per top
 * subaccount + Other) into row-oriented date periods with a per-period Total
 * column and optional running Cum.Total.
 */
function prepareAggregatedWithSubAccountsModel(
  groupKey: TimeInterval,
  account: Account,
  state: Readonly<AppState>,
  options: { negated: boolean; aggregatedTotal: boolean },
): AggregatedSubAccountsRegisterModel {
  const dates = groupKey.range(state.StartDate, state.EndDate);
  const groups = groupByWithSubAccounts(
    account,
    groupKey,
    state.View.AggregatedSubAccountMax,
    state.StartDate,
    state.EndDate,
    {
      negated: options.negated,
      exclude: state.View.ExcludeSubAccounts,
      includeClosed: state.ShowClosedAccounts,
    },
  );
  const maxLabelLength = Math.round(150 / state.View.AggregatedSubAccountMax);
  const subAccountHeaders: SubAccountHeader[] = groups.map((g) => ({
    account: g.account,
    label: g.account
      ? shortenAccountName(account.relativeName(g.account), maxLabelLength)
      : "Other",
  }));

  const style = state.View.AggregationStyle;
  const total = new Amount(0, account.commodity);
  const rows: AggregatedCell[][] = dates.map((date, i) => {
    const balance = new Amount(0, account.commodity);
    const sum = new Amount(0, account.commodity);
    const postings: Posting[] = [];
    const periodGroups = groups.map((gs) => {
      const g = gs.groups[i];
      if (g.date.getTime() != date.getTime()) {
        throw new Error("date mismatch transposing groups");
      }
      postings.push(...g.postings);
      sum.addIn(g.sum, g.date);
      balance.addIn(g.balance, g.date);
      return g;
    });
    total.addIn(sum, date);
    const totalGroup: PostingGroup = {
      date,
      postings,
      sum,
      total: Amount.clone(total),
      balance,
    };
    const rowGroups = [...periodGroups, totalGroup];
    const cells: AggregatedCell[] = rowGroups.map((g) => ({
      group: g,
      text: balanceOrSum(g, style).toString(),
      isAmount: true,
    }));
    cells.unshift({
      group: rowGroups[0],
      text: dateToString(date),
      isAmount: false,
    });
    if (options.aggregatedTotal) {
      cells.push({
        group: totalGroup,
        text: totalGroup.total.toString(),
        isAmount: true,
      });
    }
    return cells;
  });

  return {
    mode: "aggregated-subaccounts",
    account,
    aggregatedTotal: options.aggregatedTotal,
    subAccountHeaders,
    rows,
  };
}

export function prepareRegisterModel(
  state: Readonly<AppState>,
  options: ViewCategoryOptions = {},
): RegisterModel {
  const account = state.SelectedAccount;
  const negated = Boolean(options.negated);
  const aggregatedTotal = Boolean(options.aggregatedTotal);
  const groupKey = Aggregation[state.View.Aggregate];

  if (groupKey) {
    if (state.View.ShowSubAccounts) {
      return prepareAggregatedWithSubAccountsModel(groupKey, account, state, {
        negated,
        aggregatedTotal,
      });
    }
    return prepareAggregatedModel(groupKey, account, state, aggregatedTotal);
  }

  const postings = state.View.ShowSubAccounts
    ? account.withAllChildPostings(state.StartDate, state.EndDate, {
        exclude: state.View.ExcludeSubAccounts,
        includeClosed: state.ShowClosedAccounts,
      })
    : trimToDateRange(account.postings, state.StartDate, state.EndDate);

  return preparePostingTableModel(account, postings, {
    showSubAccounts: state.View.ShowSubAccounts,
    showLocation: state.View.ShowLocation,
    showNotes: state.View.ShowNotes,
  });
}

export function renderRegister(
  container: HTMLElement,
  model: RegisterModel,
  actions: ViewActions,
): void {
  container.replaceChildren();
  if (model.mode === "full") {
    if (model.rows.length === 0) {
      renderEmptyState(container, "No postings in the selected date range.");
      return;
    }
    renderPostingTable(container, model);
    return;
  }

  if (model.mode === "aggregated") {
    if (model.rows.length === 0) {
      renderEmptyState(container, "No periods in the selected date range.");
      return;
    }
    const table = createDataTable(container, model.columns);
    table
      .append("tbody")
      .selectAll("tr")
      .data(model.rows)
      .join("tr")
      .classed("even", (_, i) => i % 2 == 0)
      .selectAll("td")
      .data((row) => row)
      .join("td")
      .classed("amount", (c) => c.isAmount)
      .classed("clickable", true)
      .attr("tabindex", 0)
      .text((c) => c.text)
      .on("click", (_, c) => actions.openDetails(c.group))
      .on("keydown", (e: KeyboardEvent, c) =>
        onActivateKey(e, () => actions.openDetails(c.group)),
      );
    return;
  }

  if (model.rows.length === 0 || model.subAccountHeaders.length === 0) {
    renderEmptyState(
      container,
      "No subaccount postings in the selected date range.",
    );
    return;
  }

  const table = select(container).append("table").classed("data-table", true);
  const header = table.append("thead").append("tr");
  header
    .selectAll("th")
    .data(model.subAccountHeaders)
    .join("th")
    .classed("clickable", (h) => Boolean(h.account))
    .attr("tabindex", (h) => (h.account ? 0 : null))
    .attr("title", (h) => (h.account ? "Click to exclude subaccount" : null))
    .on("click", (_, h) => {
      if (h.account) actions.excludeSubAccount(h.account);
    })
    .on("keydown", (e: KeyboardEvent, h) => {
      if (h.account) {
        const acc = h.account;
        onActivateKey(e, () => actions.excludeSubAccount(acc));
      }
    })
    .text((h) => h.label);
  header.insert("th", ":first-child").text("Date");
  header.append("th").text("Total");
  if (model.aggregatedTotal) header.append("th").text("Cum.Total");

  table
    .append("tbody")
    .selectAll("tr")
    .data(model.rows)
    .join("tr")
    .classed("even", (_, i) => i % 2 == 0)
    .selectAll("td")
    .data((row) => row)
    .join("td")
    .classed("amount", (c) => c.isAmount)
    .classed("clickable", true)
    .attr("tabindex", 0)
    .text((c) => c.text)
    .on("click", (_, c) => actions.openDetails(c.group, true))
    .on("keydown", (e: KeyboardEvent, c) =>
      onActivateKey(e, () => actions.openDetails(c.group, true)),
    );
}

export const RegisterView: ViewDefinition<RegisterModel> = {
  id: "Register",
  label: "Register",
  controls(state, actions): ControlSpec[] {
    const controls: ControlSpec[] = [
      {
        kind: "checkbox",
        id: "includeSubAccounts",
        label: "SubAccounts",
        checked: state.View.ShowSubAccounts,
        onChange: (checked) =>
          actions.setViewOption({ ShowSubAccounts: checked }),
      },
      aggregateControl(state, actions, true),
    ];
    if (state.View.Aggregate == "None") {
      controls.push(
        {
          kind: "checkbox",
          id: "includeNotes",
          label: "Show Notes",
          checked: state.View.ShowNotes,
          onChange: (checked) => actions.setViewOption({ ShowNotes: checked }),
        },
        {
          kind: "checkbox",
          id: "showLocation",
          label: "Show Location",
          checked: state.View.ShowLocation,
          onChange: (checked) =>
            actions.setViewOption({ ShowLocation: checked }),
        },
      );
    } else {
      controls.push(aggregationStyleControl(state, actions));
      if (state.View.ShowSubAccounts) {
        controls.push(
          subAccountMaxControl(state, actions),
          excludedSubAccountsControl(state.SelectedAccount, state, actions),
        );
      }
    }
    return controls;
  },
  prepare: prepareRegisterModel,
  render: renderRegister,
};
