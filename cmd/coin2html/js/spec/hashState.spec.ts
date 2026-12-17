import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts, MaxDate, MinDate } from "../src/account";
import {
  decodeHash,
  encodeHash,
  resolveHashNavigation,
  stateToHash,
} from "../src/hashState";
import { createStore } from "../src/state";
import { dateToString, parseDate } from "../src/utils";
import { loadFixture } from "./setup";

describe("hashState pure encoding and decoding", () => {
  it("omits defaults and produces empty string when all values match defaults", () => {
    const defaults = {
      account: "Assets",
      view: "Balances",
      from: "2020-01-01",
      to: "2020-12-31",
      closed: false,
    };
    assert.equal(encodeHash(defaults, defaults), "");

    const encoded = encodeHash(
      {
        account: "Expenses:Food",
        view: "Register",
        from: "2020-02-01",
        to: "2020-03-31",
        closed: true,
      },
      defaults,
    );
    assert.ok(encoded.startsWith("#"));
    assert.deepEqual(decodeHash(encoded), {
      account: "Expenses:Food",
      view: "Register",
      from: "2020-02-01",
      to: "2020-03-31",
      closed: true,
    });
  });

  it("ignores malformed dates and empty hashes in decodeHash", () => {
    assert.deepEqual(decodeHash(""), {});
    assert.deepEqual(decodeHash("#"), {});
    assert.deepEqual(
      decodeHash("#account=Assets:Bank&from=not-a-date&to=2020-06-30&closed=0"),
      {
        account: "Assets:Bank",
        to: "2020-06-30",
        closed: false,
      },
    );
  });

  it("round-trips stateToHash and resolveHashNavigation with fallbacks", () => {
    loadFixture("basic");
    const store = createStore();
    store.init({
      account: Accounts["Expenses:Food"],
      view: "Register",
      startDate: parseDate("2020-02-01"),
      endDate: parseDate("2020-03-31"),
      showClosedAccounts: true,
    });

    const defaults = {
      account: "Assets",
      view: "Balances",
      from: dateToString(MinDate),
      to: dateToString(MaxDate),
      closed: false,
    };
    const hash = stateToHash(store.state, defaults);
    const nav = resolveHashNavigation(hash, {
      accounts: Accounts,
      defaultAccount: Accounts.Assets,
      minDate: MinDate,
      maxDate: MaxDate,
    });
    assert.equal(nav.account, Accounts["Expenses:Food"]);
    assert.equal(nav.view, "Register");
    assert.equal(dateToString(nav.startDate), "2020-02-01");
    assert.equal(dateToString(nav.endDate), "2020-03-31");
    assert.equal(nav.showClosedAccounts, true);
  });

  it("falls back to defaultAccount for unknown accounts and clamps inverted dates", () => {
    loadFixture("basic");
    const nav = resolveHashNavigation(
      "#account=Does:Not:Exist&from=2020-06-01&to=2020-05-01",
      {
        accounts: Accounts,
        defaultAccount: Accounts.Assets,
        minDate: MinDate,
        maxDate: MaxDate,
      },
    );
    assert.equal(nav.account, Accounts.Assets);
    assert.equal(dateToString(nav.startDate), "2020-06-01");
    assert.equal(dateToString(nav.endDate), "2020-06-01");
  });
});

describe("hashState integration with AppStore.applyNavigation", () => {
  beforeEach(() => {
    loadFixture("basic");
  });

  it("applies decoded navigation state in a single transition", () => {
    const store = createStore();
    store.init({
      account: Accounts.Assets,
      startDate: MinDate,
      endDate: MaxDate,
    });

    const nav = resolveHashNavigation(
      "#account=Expenses:Food&view=Aggregated+Register+-+Chart&from=2020-01-01&to=2020-03-31&closed=1",
      {
        accounts: Accounts,
        defaultAccount: Accounts.Assets,
        minDate: MinDate,
        maxDate: MaxDate,
      },
    );
    const dirty = store.applyNavigation(nav);
    assert.equal(store.state.SelectedAccount, Accounts["Expenses:Food"]);
    assert.equal(store.state.AccountListRoot, Accounts.Expenses);
    assert.equal(store.state.SelectedView, "Aggregated Register - Chart");
    assert.equal(store.state.View.Aggregate, "Weekly");
    assert.equal(store.state.ShowClosedAccounts, true);
    assert.equal(dirty.has("sidebar"), true);
    assert.equal(dirty.has("header"), true);
    assert.equal(dirty.has("viewBody"), true);
  });
});
