/**
 * Tabular Balances view: displays each account's own balance and rolled-up
 * subtree total as of `state.EndDate`, filtered by `BalanceDepth`.
 *
 * Descendant rows are clickable (and keyboard-activatable) to drill down; the
 * root row itself (`r.account === model.account`) is intentionally non-clickable.
 */
import type { Account } from "./account";
import type { Amount } from "./commodity";
import { createDataTable, onActivateKey, renderEmptyState } from "./controls";
import type { AppState, ViewActions } from "./state";
import { balanceDepthControl, type ViewDefinition } from "./viewTypes";

export type BalancesRow = {
  account: Account;
  relativeName: string;
  balance: Amount;
  total: Amount;
};

export type BalancesModel = {
  account: Account;
  rows: BalancesRow[];
};

export function prepareBalancesModel(state: Readonly<AppState>): BalancesModel {
  const account = state.SelectedAccount;
  const balances = account
    .withAllChildBalances(state.EndDate, {
      includeClosed: state.ShowClosedAccounts,
    })
    .filter((b) => b.account.depthFrom(account) <= state.View.BalanceDepth);

  return {
    account,
    rows: balances.map((b) => ({
      account: b.account,
      relativeName: account.relativeName(b.account),
      balance: b.balance,
      total: b.total,
    })),
  };
}

export function renderBalances(
  container: HTMLElement,
  model: BalancesModel,
  actions: ViewActions,
): void {
  if (model.rows.length === 0) {
    renderEmptyState(container, "No account balances to display.");
    return;
  }
  container.replaceChildren();
  const table = createDataTable(container, ["Balance", "Total", "Account"]);

  table
    .append("tbody")
    .selectAll("tr")
    .data(model.rows)
    .join("tr")
    .classed("even", (_, i) => i % 2 == 0)
    .classed("clickable", (r) => r.account !== model.account)
    .attr("tabindex", (r) => (r.account !== model.account ? 0 : null))
    .on("click", (_, r) => {
      if (r.account !== model.account) {
        actions.selectAccount(r.account);
      }
    })
    .on("keydown", (e: KeyboardEvent, r) => {
      if (r.account !== model.account) {
        onActivateKey(e, () => actions.selectAccount(r.account));
      }
    })
    .selectAll("td")
    .data((r) => [
      [r.balance.toString(), true] as const,
      [r.total.toString(), true] as const,
      [r.relativeName, false] as const,
    ])
    .join("td")
    .classed("amount", ([, isAmount]) => isAmount)
    .text(([text]) => text);
}

export const BalancesView: ViewDefinition<BalancesModel> = {
  id: "Balances",
  label: "Balances",
  controls: (state, actions) => [balanceDepthControl(state, actions)],
  prepare: (state) => prepareBalancesModel(state),
  render: renderBalances,
};
