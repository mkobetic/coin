import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts, MaxDate, MinDate } from "../src/account";
import { Amount } from "../src/commodity";
import {
  type AppStore,
  aggregationForTimeRange,
  createStore,
  defaultState,
  type UIRegion,
  updateAggregationForTimeRange,
} from "../src/state";
import {
  type Aggregation,
  AggregationStyle,
  type PostingGroup,
  parseDate,
} from "../src/utils";
import { loadFixture } from "./setup";

function sampleGroup(): PostingGroup {
  return {
    date: parseDate("2020-01-01"),
    postings: [],
    sum: Amount.parse("10.00 CAD"),
    total: Amount.parse("10.00 CAD"),
    balance: Amount.parse("10.00 CAD"),
  };
}

describe("state pure helpers", () => {
  it("defaultState returns clean defaults", () => {
    const state = defaultState();
    assert.equal(state.SelectedView, "Balances");
    assert.equal(state.ShowClosedAccounts, false);
    assert.equal(state.Details, null);
    assert.equal(state.View.ShowSubAccounts, false);
    assert.deepEqual(state.View.ExcludeSubAccounts, []);
    assert.equal(state.View.ShowNotes, false);
    assert.equal(state.View.ShowLocation, false);
    assert.equal(state.View.Aggregate, "None");
    assert.equal(state.View.AggregatedSubAccountMax, 5);
    assert.equal(state.View.AggregationStyle, AggregationStyle.Flows);
    assert.equal(state.View.BalanceDepth, 3);
  });

  it("updateAggregationForTimeRange preserves None", () => {
    const state = defaultState();
    state.View.Aggregate = "None";
    state.StartDate = parseDate("2010-01-01");
    state.EndDate = parseDate("2020-01-01");
    updateAggregationForTimeRange(state);
    assert.equal(state.View.Aggregate, "None");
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
    it(`aggregationForTimeRange / updateAggregationForTimeRange: ${label}`, () => {
      const start = parseDate("2020-01-01");
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      assert.equal(aggregationForTimeRange(start, end), expected);

      const state = defaultState();
      state.View.Aggregate = "Monthly";
      state.StartDate = start;
      state.EndDate = end;
      updateAggregationForTimeRange(state);
      assert.equal(state.View.Aggregate, expected);
    });
  }
});

describe("AppStore transitions and invariants", () => {
  let store: AppStore;
  let emitted: Set<UIRegion>[];

  beforeEach(() => {
    loadFixture("accounts");
    store = createStore();
    emitted = [];
    store.subscribe((regions) => {
      emitted.push(new Set(regions));
    });
    store.init({
      account: Accounts.Assets,
      startDate: MinDate,
      endDate: MaxDate,
    });
    emitted.length = 0;
  });

  it("initializes state and notifies all regions", () => {
    const fresh = createStore();
    const dirty = fresh.init({
      account: Accounts.Assets,
      startDate: parseDate("2020-01-01"),
      endDate: parseDate("2020-12-31"),
    });
    assert.equal(fresh.state.SelectedAccount, Accounts.Assets);
    assert.equal(fresh.state.AccountListRoot, Accounts.Assets);
    assert.equal(fresh.state.SelectedView, "Balances");
    assert.deepEqual([...dirty].sort(), [
      "details",
      "header",
      "sidebar",
      "viewBody",
      "viewControls",
    ]);
  });

  it("selectAccount updates selection without re-rooting sidebar for descendants", () => {
    const checking = Accounts["Assets:Bank:Checking"];
    store.excludeSubAccount(Accounts["Assets:Bank"]);
    store.openDetails(sampleGroup());
    emitted.length = 0;

    const dirty = store.selectAccount(checking);
    assert.equal(store.state.SelectedAccount, checking);
    assert.equal(store.state.AccountListRoot, Accounts.Assets);
    assert.deepEqual(store.state.View.ExcludeSubAccounts, []);
    assert.equal(store.state.Details, null);
    assert.equal(dirty.has("sidebar"), false);
    assert.equal(dirty.has("header"), true);
    assert.equal(dirty.has("viewBody"), true);
    assert.equal(dirty.has("details"), true);
  });

  it("selectAccount re-roots sidebar on rerootSidebar or climbing above AccountListRoot", () => {
    const bank = Accounts["Assets:Bank"];
    const checking = Accounts["Assets:Bank:Checking"];

    let dirty = store.selectAccount(bank, { rerootSidebar: true });
    assert.equal(store.state.AccountListRoot, bank);
    assert.equal(dirty.has("sidebar"), true);

    dirty = store.selectAccount(checking);
    assert.equal(store.state.AccountListRoot, bank);
    assert.equal(dirty.has("sidebar"), false);

    // Clicking ancestor breadcrumb climbs above AccountListRoot and refreshes sidebar
    dirty = store.selectAccount(Accounts.Assets);
    assert.equal(store.state.AccountListRoot, Accounts.Assets);
    assert.equal(dirty.has("sidebar"), true);
  });

  it("selectView coerces Aggregate away from None when required by view", () => {
    assert.equal(store.state.View.Aggregate, "None");
    store.openDetails(sampleGroup());

    const dirty = store.selectView("Aggregated Register - Chart");
    assert.equal(store.state.SelectedView, "Aggregated Register - Chart");
    assert.equal(store.state.View.Aggregate, "Monthly"); // ~365 days -> Monthly
    assert.equal(store.state.Details, null);
    assert.equal(dirty.has("viewBody"), true);
    assert.equal(dirty.has("details"), true);

    // Attempting to set Aggregate back to None while on chart view keeps it non-None
    store.setViewOption({ Aggregate: "None" });
    assert.equal(store.state.View.Aggregate, "Monthly");
  });

  it("selectRoot falls back to available view when switching from chart to Unbalanced", () => {
    store.selectView("Balances - Chart");
    assert.equal(store.state.SelectedView, "Balances - Chart");

    const dirty = store.selectRoot(Accounts.Unbalanced);
    assert.equal(store.state.SelectedAccount, Accounts.Unbalanced);
    assert.equal(store.state.AccountListRoot, Accounts.Unbalanced);
    assert.equal(store.state.SelectedView, "Balances");
    assert.equal(dirty.has("sidebar"), true);
    assert.equal(dirty.has("header"), true);
  });

  it("setDateRange invalidates sidebar, closes details, and recalculates aggregation", () => {
    store.setViewOption({ Aggregate: "Yearly" });
    store.openDetails(sampleGroup());
    emitted.length = 0;

    const start = parseDate("2020-01-01");
    const end = parseDate("2020-03-31");
    const dirty = store.setDateRange(start, end);

    assert.equal(store.state.StartDate, start);
    assert.equal(store.state.EndDate, end);
    assert.equal(store.state.View.Aggregate, "Weekly");
    assert.equal(store.state.Details, null);
    assert.equal(dirty.has("sidebar"), true);
    assert.equal(dirty.has("header"), true);
    assert.equal(dirty.has("viewBody"), true);
    assert.equal(dirty.has("details"), true);
  });

  it("setShowClosedAccounts updates flag, invalidates sidebar, and closes details", () => {
    store.openDetails(sampleGroup());
    const dirty = store.setShowClosedAccounts(true);
    assert.equal(store.state.ShowClosedAccounts, true);
    assert.equal(store.state.Details, null);
    assert.equal(dirty.has("sidebar"), true);
    assert.equal(dirty.has("viewBody"), true);
  });

  it("setViewOption clamps numeric bounds and updates options", () => {
    store.setViewOption({ BalanceDepth: 0, AggregatedSubAccountMax: -3 });
    assert.equal(store.state.View.BalanceDepth, 1);
    assert.equal(store.state.View.AggregatedSubAccountMax, 1);

    store.setViewOption({
      ShowSubAccounts: true,
      ShowNotes: true,
      ShowLocation: true,
      AggregationStyle: AggregationStyle.Balances,
    });
    assert.equal(store.state.View.ShowSubAccounts, true);
    assert.equal(store.state.View.ShowNotes, true);
    assert.equal(store.state.View.ShowLocation, true);
    assert.equal(store.state.View.AggregationStyle, AggregationStyle.Balances);
  });

  it("excludeSubAccount and includeSubAccount deduplicate and emit on change only", () => {
    const bank = Accounts["Assets:Bank"];
    let dirty = store.excludeSubAccount(bank);
    assert.deepEqual(store.state.View.ExcludeSubAccounts, [bank]);
    assert.equal(dirty.has("viewBody"), true);

    // Duplicate exclude is a no-op
    dirty = store.excludeSubAccount(bank);
    assert.equal(dirty.size, 0);

    dirty = store.includeSubAccount(bank);
    assert.deepEqual(store.state.View.ExcludeSubAccounts, []);
    assert.equal(dirty.has("viewBody"), true);

    // Including an account not in list is a no-op
    dirty = store.includeSubAccount(bank);
    assert.equal(dirty.size, 0);
  });

  it("openDetails and closeDetails only emit details region", () => {
    const group = sampleGroup();
    let dirty = store.openDetails(group, true);
    assert.deepEqual(store.state.Details, { group, withSubaccounts: true });
    assert.deepEqual([...dirty], ["details"]);

    dirty = store.closeDetails();
    assert.equal(store.state.Details, null);
    assert.deepEqual([...dirty], ["details"]);

    // Closing when already closed is a no-op
    dirty = store.closeDetails();
    assert.equal(dirty.size, 0);
  });

  it("subscribe returns an unsubscribe function", () => {
    let calls = 0;
    const unsub = store.subscribe(() => {
      calls++;
    });
    store.selectView("Register");
    assert.equal(calls, 1);
    unsub();
    store.selectView("Balances");
    assert.equal(calls, 1);
  });
});
