import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { parseDate } from "../src/utils";
import {
  type Aggregation,
  AggregationStyle,
  DefaultViews,
  parsePositiveInt,
  resetState,
  State,
  updateAggregationForTimeRange,
  Views,
  viewsForRoot,
} from "../src/views";

describe("views pure state logic", () => {
  beforeEach(() => {
    resetState();
  });

  it("resetState restores defaults after mutations", () => {
    State.ShowClosedAccounts = true;
    State.View.ShowSubAccounts = true;
    State.View.ShowNotes = true;
    State.View.ShowLocation = true;
    State.View.Aggregate = "Yearly";
    State.View.AggregatedSubAccountMax = 12;
    State.View.AggregationStyle = AggregationStyle.Balances;
    State.View.BalanceDepth = 1;

    resetState();

    assert.equal(State.SelectedView, "Balances");
    assert.equal(State.ShowClosedAccounts, false);
    assert.equal(State.View.ShowSubAccounts, false);
    assert.deepEqual(State.View.ExcludeSubAccounts, []);
    assert.equal(State.View.ShowNotes, false);
    assert.equal(State.View.ShowLocation, false);
    assert.equal(State.View.Aggregate, "None");
    assert.equal(State.View.AggregatedSubAccountMax, 5);
    assert.equal(State.View.AggregationStyle, AggregationStyle.Flows);
    assert.equal(State.View.BalanceDepth, 3);
  });

  it("updateAggregationForTimeRange preserves None", () => {
    State.View.Aggregate = "None";
    State.StartDate = parseDate("2010-01-01");
    State.EndDate = parseDate("2020-01-01");
    updateAggregationForTimeRange();
    assert.equal(State.View.Aggregate, "None");
  });

  const rangeCases: [string, number, keyof typeof Aggregation][] = [
    ["30 days -> Weekly", 30, "Weekly"],
    ["179 days -> Weekly", 179, "Weekly"],
    ["180 days -> Monthly", 180, "Monthly"],
    ["539 days -> Monthly", 539, "Monthly"],
    ["540 days -> Quarterly", 540, "Quarterly"],
    ["1824 days -> Quarterly", 1824, "Quarterly"],
    ["1825 days -> Yearly", 1825, "Yearly"],
    ["3650 days -> Yearly", 3650, "Yearly"],
  ];
  for (const [label, days, expected] of rangeCases) {
    it(`updateAggregationForTimeRange: ${label}`, () => {
      State.View.Aggregate = "Monthly";
      const start = parseDate("2020-01-01");
      State.StartDate = start;
      State.EndDate = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      updateAggregationForTimeRange();
      assert.equal(State.View.Aggregate, expected);
    });
  }

  it("Views registry exposes expected views per root category", () => {
    for (const root of [
      "Assets",
      "Liabilities",
      "Income",
      "Expenses",
    ] as const) {
      assert.deepEqual(Object.keys(Views[root]), [
        "Balances",
        "Register",
        "Balances - Chart",
        "Aggregated Register - Chart",
      ]);
    }
    for (const root of ["Equity", "Unbalanced"] as const) {
      assert.deepEqual(Object.keys(Views[root]), ["Balances", "Register"]);
    }
  });

  it("viewsForRoot returns category views and falls back for unknown roots", () => {
    assert.equal(viewsForRoot("Assets"), Views.Assets);
    assert.equal(viewsForRoot("Expenses"), Views.Expenses);
    assert.equal(viewsForRoot("CustomRoot"), DefaultViews);
    assert.deepEqual(Object.keys(viewsForRoot("CustomRoot")), [
      "Balances",
      "Register",
    ]);
  });

  it("parsePositiveInt clamps non-positive values and keeps fallback on NaN", () => {
    assert.equal(parsePositiveInt("5", 3), 5);
    assert.equal(parsePositiveInt("1", 3), 1);
    assert.equal(parsePositiveInt("0", 3), 1);
    assert.equal(parsePositiveInt("-4", 3), 1);
    assert.equal(parsePositiveInt("", 3), 3);
    assert.equal(parsePositiveInt("abc", 5), 5);
  });
});
