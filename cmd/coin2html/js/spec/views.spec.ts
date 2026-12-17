import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePositiveInt } from "../src/controls";
import {
  DefaultViews,
  RegistryViewPolicy,
  Views,
  viewRequiresAggregation,
  viewsForRoot,
} from "../src/viewRegistry";

describe("viewRegistry and control helpers", () => {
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

  it("RegistryViewPolicy exposes available views and aggregation requirement", () => {
    assert.deepEqual(RegistryViewPolicy.availableViews("Assets"), [
      "Balances",
      "Register",
      "Balances - Chart",
      "Aggregated Register - Chart",
    ]);
    assert.deepEqual(RegistryViewPolicy.availableViews("CustomRoot"), [
      "Balances",
      "Register",
    ]);
    assert.equal(viewRequiresAggregation("Aggregated Register - Chart"), true);
    assert.equal(viewRequiresAggregation("Register"), false);
    assert.equal(viewRequiresAggregation("Balances"), false);
    assert.equal(Views.Assets["Balances - Chart"].resizable, true);
    assert.equal(Views.Assets["Aggregated Register - Chart"].resizable, true);
    assert.equal(Views.Assets.Balances.resizable, false);
    assert.equal(Views.Assets.Register.resizable, false);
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
