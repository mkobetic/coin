import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Accounts, MaxDate, MinDate, Roots } from "../src/account";
import { loadFixture } from "./setup";

// Template spec demonstrating how to seed regular TypeScript tests from a .coin -> .json fixture.
// Regenerate spec/fixtures/accounts.json after editing accounts.coin via `make fixtures-ts`.
describe("account model (from accounts.coin fixture)", () => {
  beforeEach(() => {
    loadFixture("accounts");
  });

  it("loads root accounts and dataset date bounds", () => {
    assert.deepEqual(
      Roots.map((a) => a.fullName),
      ["Assets", "Expenses", "Income", "Unbalanced"],
    );
    assert.equal(MinDate.getFullYear(), 2020);
    assert.equal(MinDate.getMonth(), 0);
    assert.equal(MaxDate.getFullYear(), 2020);
    assert.equal(MaxDate.getMonth(), 11);
  });

  it("navigates account hierarchy", () => {
    const assets = Accounts.Assets;
    const checking = Accounts["Assets:Bank:Checking"];
    const food = Accounts["Expenses:Food"];

    assert.equal(checking.getRootAccount(), assets);
    assert.deepEqual(
      checking.withAllParents().map((a) => a.fullName),
      ["Assets", "Assets:Bank", "Assets:Bank:Checking"],
    );
    assert.equal(assets.isParentOf(checking), true);
    assert.equal(assets.isParentOf(food), false);
    assert.equal(assets.relativeName(checking), ":Bank:Checking");
    assert.equal(checking.depthFrom(assets), 2);
    assert.equal(checking.depthFrom(food), -1);
  });

  it("propagates closed state from parent accounts", () => {
    const old = Accounts["Assets:Archive:Old"];
    assert.equal(old.isClosed(new Date("2020/01/15")), false);
    assert.equal(old.isClosed(new Date("2020/02/01")), true);
    assert.equal(old.isClosed(new Date("2020/03/01")), true);
  });

  it("computes balanceAt across dates", () => {
    const checking = Accounts["Assets:Bank:Checking"];
    assert.equal(
      checking.balanceAt(new Date("2020/01/01")).toString(),
      "0.00 CAD",
    );
    assert.equal(
      checking.balanceAt(new Date("2020/01/15")).toString(),
      "1,000.00 CAD",
    );
    assert.equal(
      checking.balanceAt(new Date("2020/02/15")).toString(),
      "879.50 CAD",
    );
  });

  it("preserves transaction metadata, tags, assertions, and posting links", () => {
    const checking = Accounts["Assets:Bank:Checking"];
    assert.equal(checking.postings.length, 2);

    const [paycheck, grocery] = checking.postings;
    assert.equal(paycheck.transaction.code, "101");
    assert.equal(paycheck.balance_asserted, true);
    assert.equal(
      paycheck.transaction.other(paycheck).account,
      Accounts["Income:Salary"],
    );

    const foodPosting = grocery.transaction.other(grocery);
    assert.equal(foodPosting.account, Accounts["Expenses:Food"]);
    assert.deepEqual(grocery.transaction.notes, ["#trip:weekly"]);
    assert.deepEqual(foodPosting.notes, ["#cat:food"]);
    assert.deepEqual(foodPosting.tags, { cat: "food" });
  });
});
