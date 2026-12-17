import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts } from "../src/account";
import { createStore } from "../src/state";
import { parseDate } from "../src/utils";
import {
  AggregatedRegisterChartView,
  chartPalette,
  contrastTextColor,
  prepareAggregatedChartModel,
} from "../src/viewsAggregatedRegisterChart";
import { loadFixture } from "./setup";

describe("viewsAggregatedRegisterChart view model", () => {
  beforeEach(() => {
    loadFixture("basic");
  });

  it("computes stacked offsets, widths, maxValue, and Other bucketing", () => {
    const store = createStore();
    store.init({
      account: Accounts.Expenses,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-05-01"),
    });
    store.selectView("Aggregated Register - Chart");
    store.setViewOption({
      Aggregate: "Monthly",
      AggregatedSubAccountMax: 2,
    });

    const model = prepareAggregatedChartModel(store.state);
    assert.equal(model.dates.length, 4);
    assert.deepEqual(
      model.series.map((s) => s.label),
      [":Rent", "Other"],
    );
    // March: Rent 500 + Other (Food 250) = 750 (largest month)
    assert.equal(model.maxValue, 750);
    assert.equal(model.series[0].segments[2].offset, 0);
    assert.equal(model.series[0].segments[2].width, 500);
    assert.equal(model.series[1].segments[2].offset, 500);
    assert.equal(model.series[1].segments[2].width, 250);
    assert.equal(model.series[0].segments[2].title, "Expenses:Rent 500.00 CAD");
    assert.equal(model.series[1].segments[2].title, "Other 250.00 CAD");
  });

  it("handles negated income accounts and excludes subaccounts", () => {
    const store = createStore();
    store.init({
      account: Accounts.Income,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-05-01"),
    });
    store.selectView("Aggregated Register - Chart");
    store.setViewOption({ Aggregate: "Monthly" });

    const model = prepareAggregatedChartModel(store.state, { negated: true });
    // March Salary = -2000 -> negated width = 2000
    assert.equal(model.maxValue, 2000);

    store.excludeSubAccount(Accounts["Income:Salary"]);
    const excluded = prepareAggregatedChartModel(store.state, {
      negated: true,
    });
    assert.deepEqual(
      excluded.series.map((s) => s.account?.fullName),
      ["Income:Bonus"],
    );
    assert.equal(excluded.maxValue, 400);
  });

  it("picks high-contrast bar text colors and exposes non-None aggregate options", () => {
    assert.equal(contrastTextColor("#1f77b4"), "#ffffff");
    assert.equal(contrastTextColor("#bcbd22"), "#1f242b");
    assert.notEqual(chartPalette("light")[0], chartPalette("dark")[0]);

    const store = createStore();
    store.init({
      account: Accounts.Expenses,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-12-31"),
    });
    store.selectView("Aggregated Register - Chart");
    const controls = AggregatedRegisterChartView.controls(
      store.state,
      store.actions,
    );
    assert.equal(controls[0].kind, "select");
    if (controls[0].kind === "select") {
      assert.equal(controls[0].options.includes("None"), false);
    }
  });
});
