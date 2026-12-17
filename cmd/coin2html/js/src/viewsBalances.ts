import type { Account } from "./account";
import type { Amount } from "./commodity";
import { createDataTable } from "./controls";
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
  container.replaceChildren();
  const table = createDataTable(container, ["Balance", "Total", "Account"]);

  table
    .append("tbody")
    .selectAll("tr")
    .data(model.rows)
    .join("tr")
    .classed("even", (_, i) => i % 2 == 0)
    .classed("clickable", (r) => r.account !== model.account)
    .on("click", (_, r) => {
      if (r.account !== model.account) {
        actions.selectAccount(r.account);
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
