import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts } from "../src/account";
import { createStore } from "../src/state";
import { AggregationStyle, parseDate } from "../src/utils";
import { prepareRegisterModel, RegisterView } from "../src/viewsRegister";
import { loadFixture } from "./setup";

describe("viewsRegister view model", () => {
  beforeEach(() => {
    loadFixture("basic");
  });

  it("prepares full register with optional notes and location", () => {
    const store = createStore();
    store.init({
      account: Accounts["Expenses:Food"],
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-03-31"),
    });
    store.setViewOption({ ShowNotes: true, ShowLocation: true });

    const model = prepareRegisterModel(store.state);
    assert.equal(model.mode, "full");
    assert.deepEqual(model.columns, [
      "Date",
      "Description",
      "Account",
      "Amount",
      "Balance",
      "Cum.Total",
      "Location",
    ]);
    assert.equal(model.rows.length, 3);
    assert.equal(model.rows[0].cells[0].text, "2020-01-15");
    assert.equal(model.rows[0].cells[3].text, "150.00 CAD");
    assert.equal(model.rows[0].cells[5].text, "150.00 CAD");
    assert.equal(model.rows[0].notes, "#cat:food");
    assert.equal(model.rows[2].cells[5].text, "500.00 CAD");
  });

  it("prepares full register with subaccounts and respects ExcludeSubAccounts", () => {
    const store = createStore();
    store.init({
      account: Accounts.Expenses,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-02-29"),
    });
    store.setViewOption({ ShowSubAccounts: true });

    const all = prepareRegisterModel(store.state);
    assert.equal(all.mode, "full");
    assert.deepEqual(all.columns, [
      "Date",
      "Description",
      "SubAccount",
      "Account",
      "Amount",
      "Cum.Total",
    ]);
    assert.equal(all.rows.length, 3); // Jan Food, Feb Rent, Feb Food

    store.excludeSubAccount(Accounts["Expenses:Rent"]);
    const filtered = prepareRegisterModel(store.state);
    assert.equal(filtered.mode, "full");
    assert.equal(filtered.rows.length, 2);
  });

  it("prepares aggregated register (Flows vs Balances and Cum.Total)", () => {
    const store = createStore();
    store.init({
      account: Accounts["Expenses:Food"],
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-04-01"),
    });
    store.setViewOption({
      Aggregate: "Monthly",
      AggregationStyle: AggregationStyle.Flows,
    });

    const flows = prepareRegisterModel(store.state, { aggregatedTotal: true });
    assert.equal(flows.mode, "aggregated");
    assert.deepEqual(flows.columns, ["Date", "Amount", "Cum.Total"]);
    assert.deepEqual(
      flows.rows.map((r) => r.map((c) => c.text)),
      [
        ["2020-01-01", "150.00 CAD", "150.00 CAD"],
        ["2020-02-01", "100.00 CAD", "250.00 CAD"],
        ["2020-03-01", "250.00 CAD", "500.00 CAD"],
      ],
    );

    store.setViewOption({ AggregationStyle: AggregationStyle.Balances });
    const balances = prepareRegisterModel(store.state);
    assert.equal(balances.mode, "aggregated");
    assert.deepEqual(balances.columns, ["Date", "Amount"]);
    assert.equal(balances.rows[2][1].text, "500.00 CAD");
  });

  it("prepares aggregated register with subaccounts and Other bucketing", () => {
    const store = createStore();
    store.init({
      account: Accounts.Expenses,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-05-01"),
    });
    store.setViewOption({
      ShowSubAccounts: true,
      Aggregate: "Monthly",
      AggregatedSubAccountMax: 2,
    });

    const model = prepareRegisterModel(store.state, { aggregatedTotal: true });
    assert.equal(model.mode, "aggregated-subaccounts");
    assert.deepEqual(
      model.subAccountHeaders.map((h) => [h.account?.fullName, h.label]),
      [
        ["Expenses:Rent", ":Rent"],
        [undefined, "Other"],
      ],
    );
    // Date + 2 subaccount cols + Total + Cum.Total = 5 cells per row
    assert.equal(model.rows.length, 4);
    assert.equal(model.rows[0].length, 5);
    assert.equal(model.rows[3][4].text, "1,730.00 CAD");
  });

  it("adapts RegisterView controls between full and aggregated modes", () => {
    const store = createStore();
    store.init({
      account: Accounts.Expenses,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-12-31"),
    });

    const fullIds = RegisterView.controls(store.state, store.actions).map(
      (c) => c.id,
    );
    assert.deepEqual(fullIds, [
      "includeSubAccounts",
      "aggregate",
      "includeNotes",
      "showLocation",
    ]);

    store.setViewOption({ Aggregate: "Monthly", ShowSubAccounts: true });
    const aggSubIds = RegisterView.controls(store.state, store.actions).map(
      (c) => c.id,
    );
    assert.deepEqual(aggSubIds, [
      "includeSubAccounts",
      "aggregate",
      "aggregationStyle",
      "subAccountMax",
      "excludedSubAccounts",
    ]);
  });
});
