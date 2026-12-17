import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts } from "../src/account";
import { createStore } from "../src/state";
import { parseDate } from "../src/utils";
import { BalancesView, prepareBalancesModel } from "../src/viewsBalances";
import { loadFixture } from "./setup";

describe("viewsBalances view model", () => {
  beforeEach(() => {
    loadFixture("basic");
  });

  it("prepares rows filtered by BalanceDepth and ShowClosedAccounts", () => {
    const store = createStore();
    store.init({
      account: Accounts.Assets,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-03-31"),
    });

    const full = prepareBalancesModel(store.state);
    assert.deepEqual(
      full.rows.map((r) => [
        r.account.fullName,
        r.relativeName,
        r.balance.toString(),
        r.total.toString(),
      ]),
      [
        ["Assets", "", "0.00 CAD", "1,700.00 CAD"],
        ["Assets:Bank", ":Bank", "0.00 CAD", "1,700.00 CAD"],
        [
          "Assets:Bank:Checking",
          ":Bank:Checking",
          "1,500.00 CAD",
          "1,500.00 CAD",
        ],
        ["Assets:Bank:Savings", ":Bank:Savings", "200.00 CAD", "200.00 CAD"],
      ],
    );

    // Depth 1 excludes leaf accounts
    store.setViewOption({ BalanceDepth: 1 });
    const shallow = prepareBalancesModel(store.state);
    assert.deepEqual(
      shallow.rows.map((r) => r.account.fullName),
      ["Assets", "Assets:Bank"],
    );

    // Including closed accounts exposes Assets:Bank:Old
    store.setViewOption({ BalanceDepth: 3 });
    store.setShowClosedAccounts(true);
    const withClosed = prepareBalancesModel(store.state);
    assert.ok(
      withClosed.rows.some((r) => r.account.fullName === "Assets:Bank:Old"),
    );
  });

  it("exposes Depth number control wired to BalanceDepth", () => {
    const store = createStore();
    store.init({
      account: Accounts.Assets,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-12-31"),
    });

    const controls = BalancesView.controls(store.state, store.actions);
    assert.equal(controls.length, 1);
    assert.equal(controls[0].kind, "number");
    assert.equal(controls[0].id, "balanceDepth");
    if (controls[0].kind === "number") {
      controls[0].onChange(2);
      assert.equal(store.state.View.BalanceDepth, 2);
    }
  });
});
