import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  Accounts,
  loadJournal,
  loadTransactions,
  MaxDate,
  MinDate,
  Posting,
  Roots,
  resetJournal,
  Transaction,
} from "../src/account";
import { Amount } from "../src/commodity";
import { parseDate } from "../src/utils";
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

  it("propagates closed state from parent accounts in isClosed and allChildren", () => {
    const archive = Accounts["Assets:Archive"];
    const old = Accounts["Assets:Archive:Old"];
    assert.equal(old.isClosed(parseDate("2020/01/15")), false);
    assert.equal(old.isClosed(parseDate("2020/02/01")), true);
    assert.equal(old.isClosed(parseDate("2020/03/01")), true);

    assert.deepEqual(
      archive
        .allChildren({ asOf: parseDate("2020/01/15") })
        .map((a) => a.fullName),
      ["Assets:Archive:Old"],
    );

    assert.deepEqual(
      archive.allChildren({ asOf: parseDate("2020/02/01") }),
      [],
    );

    assert.deepEqual(
      archive
        .allChildren({ asOf: parseDate("2020/02/01"), includeClosed: true })
        .map((a) => a.fullName),
      ["Assets:Archive:Old"],
    );

    // Omitting asOf includes all children regardless of closed date
    assert.deepEqual(
      archive.allChildren().map((a) => a.fullName),
      ["Assets:Archive:Old"],
    );
  });

  it("filters closed accounts by explicit `to` date in withAllChildPostings", () => {
    const archive = Accounts["Assets:Archive"];
    const old = Accounts["Assets:Archive:Old"];
    const tx = new Transaction(parseDate("2020/01/20"), "Before close");
    new Posting(tx, old, Amount.parse("50.00 CAD"), Amount.parse("50.00 CAD"));

    // Closed on 2020/02/01: visible when querying up to 2020/01/31
    assert.equal(
      archive.withAllChildPostings(
        parseDate("2020/01/01"),
        parseDate("2020/01/31"),
      ).length,
      1,
    );
    // Excluded when querying up to 2020/02/01 unless includeClosed is true
    assert.equal(
      archive.withAllChildPostings(
        parseDate("2020/01/01"),
        parseDate("2020/02/01"),
      ).length,
      0,
    );
    assert.equal(
      archive.withAllChildPostings(
        parseDate("2020/01/01"),
        parseDate("2020/02/01"),
        { includeClosed: true },
      ).length,
      1,
    );
  });

  it("computes balanceAt across dates", () => {
    const checking = Accounts["Assets:Bank:Checking"];
    assert.equal(
      checking.balanceAt(parseDate("2020/01/01")).toString(),
      "0.00 CAD",
    );
    assert.equal(
      checking.balanceAt(parseDate("2020/01/15")).toString(),
      "1,000.00 CAD",
    );
    assert.equal(
      checking.balanceAt(parseDate("2020/02/15")).toString(),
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

    assert.equal(checking.toString(), "Assets:Bank:Checking");
    assert.equal(
      paycheck.toString(),
      "Assets:Bank:Checking 1,000.00 CAD = 1,000.00 CAD",
    );
    assert.equal(grocery.toString(), "Assets:Bank:Checking -120.50 CAD");
    assert.equal(paycheck.transaction.toString(), "2020-01-10 Paycheck");
  });

  it("resolves Transaction.other for splits, zero postings, and throws on single-posting", () => {
    const checking = Accounts["Assets:Bank:Checking"];
    const food = Accounts["Expenses:Food"];
    const salary = Accounts["Income:Salary"];

    const split = new Transaction(parseDate("2020/03/01"), "Split");
    const p1 = new Posting(
      split,
      checking,
      Amount.parse("-100.00 CAD"),
      Amount.parse("779.50 CAD"),
    );
    const p2 = new Posting(
      split,
      food,
      Amount.parse("60.00 CAD"),
      Amount.parse("180.50 CAD"),
    );
    const p3 = new Posting(
      split,
      salary,
      Amount.parse("40.00 CAD"),
      Amount.parse("-960.00 CAD"),
    );
    assert.equal(split.other(p1), p2);
    assert.equal(split.other(p2), p1);
    assert.equal(split.other(p3), p1);

    const zeroTx = new Transaction(parseDate("2020/03/02"), "Zero");
    const z1 = new Posting(
      zeroTx,
      checking,
      Amount.parse("0.00 CAD"),
      Amount.parse("779.50 CAD"),
    );
    const z2 = new Posting(
      zeroTx,
      food,
      Amount.parse("0.00 CAD"),
      Amount.parse("180.50 CAD"),
    );
    assert.equal(zeroTx.other(z1), z2);

    const single = new Transaction(parseDate("2020/03/03"), "Lone");
    const lone = new Posting(
      single,
      checking,
      Amount.parse("10.00 CAD"),
      Amount.parse("789.50 CAD"),
    );
    assert.throws(() => single.other(lone), /No other posting/);
  });

  it("handles empty transactions, multi-year bounds, and unknown accounts", () => {
    resetJournal();
    loadJournal({
      commodities: { CAD: { id: "CAD", name: "Canadian Dollar", decimals: 2 } },
      accounts: {
        Assets: { name: "Assets", fullName: "Assets", commodity: "CAD" },
        Income: { name: "Income", fullName: "Income", commodity: "CAD" },
      },
      transactions: [],
    });
    assert.equal(Accounts.Assets.postings.length, 0);

    loadTransactions([
      {
        posted: "2018/06/15",
        description: "Early",
        postings: [
          { account: "Assets", quantity: "10.00 CAD", balance: "10.00 CAD" },
          { account: "Income", quantity: "-10.00 CAD", balance: "-10.00 CAD" },
        ],
      },
      {
        posted: "2022/09/20",
        description: "Late",
        postings: [
          { account: "Assets", quantity: "20.00 CAD", balance: "30.00 CAD" },
          { account: "Income", quantity: "-20.00 CAD", balance: "-30.00 CAD" },
        ],
      },
    ]);
    assert.equal(MinDate.getFullYear(), 2018);
    assert.equal(MinDate.getMonth(), 0);
    assert.equal(MaxDate.getFullYear(), 2022);
    assert.equal(MaxDate.getMonth(), 11);

    assert.throws(
      () =>
        loadTransactions([
          {
            posted: "2022/10/01",
            description: "Bad",
            postings: [
              {
                account: "Assets:Missing",
                quantity: "1.00 CAD",
                balance: "1.00 CAD",
              },
            ],
          },
        ]),
      /Unknown account: Assets:Missing/,
    );
  });
});
