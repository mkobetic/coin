import type { AppState, ViewActions } from "./state";
import {
  addBalanceDepthInput,
  addTableWithHeader,
  emptyElement,
  MainView,
} from "./views";

export function viewBalances(
  state: Readonly<AppState>,
  actions: ViewActions,
  options?: {
    negated?: boolean; // is this negatively denominated account (e.g. Income/Liability)
  },
) {
  const containerSelector = MainView;
  const account = state.SelectedAccount;
  const opts = { negated: false, aggregatedTotal: false };
  Object.assign(opts, options);
  // clear out the container
  emptyElement(containerSelector);
  addBalanceDepthInput(containerSelector, state, actions);
  const labels = ["Balance", "Total", "Account"];
  const table = addTableWithHeader(containerSelector, labels);
  let balances = account.withAllChildBalances(state.EndDate, {
    includeClosed: state.ShowClosedAccounts,
  });
  balances = balances.filter(
    (b) => b.account.depthFrom(account) <= state.View.BalanceDepth,
  );

  const rows = table.append("tbody").selectAll("tr").data(balances).enter();
  rows
    .append("tr")
    .classed("even", (_, i) => i % 2 == 0)
    .selectAll("td")
    .data((b) => [
      [b.balance, "amount"],
      [b.total, "amount"],
      [account.relativeName(b.account), "account"],
    ])
    .join("td")
    .classed("amount", ([, c]) => c == "amount")
    .text(([v]) => v.toString());
}
