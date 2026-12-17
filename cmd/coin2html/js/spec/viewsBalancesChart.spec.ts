import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts } from "../src/account";
import { createStore } from "../src/state";
import { parseDate } from "../src/utils";
import {
  prepareBalancesChartModel,
  treemapColorScale,
} from "../src/viewsBalancesChart";
import { loadFixture } from "./setup";

describe("viewsBalancesChart view model", () => {
  beforeEach(() => {
    loadFixture("basic");
  });

  it("builds stratified treemap hierarchy and respects BalanceDepth", () => {
    const store = createStore();
    store.init({
      account: Accounts.Assets,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-03-31"),
    });

    const model = prepareBalancesChartModel(store.state);
    assert.equal(model.root.value, 1700);
    assert.deepEqual(
      model.items.map((i) => [i.account.fullName, i.depth, i.value]),
      [
        ["Assets", 0, 1700],
        ["Assets:Bank", 1, 1700],
        ["Assets:Bank:Checking", 2, 1500],
        ["Assets:Bank:Savings", 2, 200],
      ],
    );

    store.setViewOption({ BalanceDepth: 2 });
    const limited = prepareBalancesChartModel(store.state);
    assert.deepEqual(
      limited.items.map((i) => i.account.fullName),
      ["Assets", "Assets:Bank"],
    );
  });

  it("negates negatively-denominated accounts and clamps non-positive values", () => {
    const store = createStore();
    store.init({
      account: Accounts.Income,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-04-30"),
    });

    const nonNegated = prepareBalancesChartModel(store.state, {
      negated: false,
    });
    assert.equal(nonNegated.root.value, 0);

    const negated = prepareBalancesChartModel(store.state, { negated: true });
    assert.equal(negated.root.value, 3600);
    const salary = negated.items.find(
      (i) => i.account.fullName === "Income:Salary",
    );
    assert.equal(salary?.value, 3200);
    assert.equal(salary?.title, "Income:Salary -3,200.00 CAD");
    assert.deepEqual(salary?.labelParts, ["Salary", "-3,200.00 CAD"]);
  });

  it("produces distinct color scales for light and dark themes", () => {
    const light = treemapColorScale(3, "light");
    const dark = treemapColorScale(3, "dark");
    assert.notEqual(light(0), dark(0));
    assert.notEqual(light(0), light(2));
    assert.notEqual(dark(0), dark(2));
  });
});
