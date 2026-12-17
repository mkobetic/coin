import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { timeMonth } from "d3-time";
import {
  Account,
  Accounts,
  MaxDate,
  MinDate,
  Posting,
  Transaction,
} from "../src/account";
import { Amount, commodity } from "../src/commodity";
import {
  AggregationStyle,
  balanceOrSum,
  dateToString,
  decodeImportedData,
  filterAccounts,
  groupByWithSubAccounts,
  last,
  type PostingGroup,
  parseDate,
  shortenAccountName,
  topN,
  trimToDateRange,
} from "../src/utils";
import { loadFixture, setupCommodities } from "./setup";

setupCommodities();

describe("parseDate and dateToString", () => {
  it("parses dash and slash dates as local midnight and round-trips", () => {
    for (const [input, expected] of [
      ["2020-01-05", "2020-01-05"],
      ["2020/01/05", "2020-01-05"],
      [" 2020/9/3 ", "2020-09-03"],
      ["2020-12-31", "2020-12-31"],
    ]) {
      const d = parseDate(input);
      assert.equal(d.getHours(), 0);
      assert.equal(d.getMinutes(), 0);
      assert.equal(dateToString(d), expected);
    }
  });

  it("falls back to Date parsing for full timestamps", () => {
    const d = parseDate("2020-06-15T12:30:00Z");
    assert.equal(d.getUTCFullYear(), 2020);
    assert.equal(d.getUTCMonth(), 5);
    assert.equal(d.getUTCDate(), 15);
    assert.equal(d.getUTCHours(), 12);
  });
});

describe("shortenAccountName", () => {
  const cases: [string, number, string][] = [
    ["Assets:Bank", 20, "Assets:Bank"],
    ["Assets:Bank", 11, "Assets:Bank"],
    ["Assets:Bank:Checking", 15, "A:Bank:Checking"],
    ["Assets:Bank:Checking", 12, "A:B:Checking"],
    [":Bank:Checking", 11, ":B:Checking"],
    ["Assets:Bank:Checking", 5, "A:B:C"],
  ];
  for (const [idx, [name, size, expected]] of cases.entries()) {
    it(`${idx}: shorten "${name}" to ${size}`, () => {
      assert.equal(shortenAccountName(name, size), expected);
    });
  }
});

describe("trimToDateRange", () => {
  beforeEach(() => {
    loadFixture("accounts");
  });

  it("handles empty list, out-of-range windows, and inclusive boundaries", () => {
    const postings = Accounts["Assets:Bank:Checking"].postings; // 2020/01/10 and 2020/02/15
    assert.deepEqual(
      trimToDateRange([], parseDate("2020/01/01"), parseDate("2020/12/31")),
      [],
    );
    // all postings before start
    assert.deepEqual(
      trimToDateRange(
        postings,
        parseDate("2020/03/01"),
        parseDate("2020/12/31"),
      ),
      [],
    );
    // all postings after end
    assert.deepEqual(
      trimToDateRange(
        postings,
        parseDate("2019/01/01"),
        parseDate("2020/01/09"),
      ),
      [],
    );
    // exact boundary match on first posting only
    assert.equal(
      trimToDateRange(
        postings,
        parseDate("2020/01/10"),
        parseDate("2020/01/10"),
      ).length,
      1,
    );
    // exact boundary match on both postings
    assert.equal(
      trimToDateRange(
        postings,
        parseDate("2020/01/10"),
        parseDate("2020/02/15"),
      ).length,
      2,
    );
    // starts after first, extends past last
    assert.equal(
      trimToDateRange(
        postings,
        parseDate("2020/02/01"),
        parseDate("2020/12/31"),
      ).length,
      1,
    );
  });
});

describe("balanceOrSum and last", () => {
  beforeEach(() => {
    setupCommodities();
  });

  it("selects sum for Flows and balance for Balances", () => {
    const group: PostingGroup = {
      date: parseDate("2020-01-01"),
      postings: [],
      sum: Amount.parse("100.00 CAD"),
      total: Amount.parse("200.00 CAD"),
      balance: Amount.parse("500.00 CAD"),
    };
    assert.equal(
      balanceOrSum(group, AggregationStyle.Flows).toString(),
      "100.00 CAD",
    );
    assert.equal(
      balanceOrSum(group, AggregationStyle.Balances).toString(),
      "500.00 CAD",
    );
  });

  it("returns undefined for empty array and last element otherwise", () => {
    assert.equal(last([]), undefined);
    assert.equal(last([1, 2, 3]), 3);
  });
});

describe("topN", () => {
  beforeEach(() => {
    setupCommodities();
  });

  const cases: [string, number, string][] = [
    [`2 CAD, 5 CAD, 3 CAD, 1 CAD, 4 CAD`, 2, `5.00 CAD, 4.00 CAD`],
    [`2 CAD, -5 CAD, -1 CAD, 4 CAD`, 3, `-5.00 CAD, 4.00 CAD, 2.00 CAD`],
  ];
  for (const [idx, [input, n, expected]] of cases.entries()) {
    it(`${idx}: ${input} top ${n}`, () => {
      const CAD = commodity`CAD`;
      const t = new Transaction(new Date(), "test");
      const a = new Account("test", "test", CAD);
      const postings = input.split(", ").map((s) => {
        const amt = Amount.parse(s);
        return new Posting(t, a, amt, amt);
      });
      const top = topN(postings, n, CAD);
      assert.deepEqual(
        top.map((p) => p.quantity.toString()),
        expected.split(", "),
      );
    });
  }

  it("handles n=0, n > length, empty list, and does not mutate input", () => {
    const CAD = commodity`CAD`;
    const t = new Transaction(new Date(), "test");
    const a = new Account("test", "test", CAD);
    const postings = ["1 CAD", "3 CAD", "2 CAD"].map((s) => {
      const amt = Amount.parse(s);
      return new Posting(t, a, amt, amt);
    });
    const originalOrder = postings.map((p) => p.quantity.toString());
    assert.deepEqual(topN([], 3, CAD), []);
    assert.deepEqual(topN(postings, 0, CAD), []);
    assert.equal(topN(postings, 10, CAD).length, 3);
    assert.deepEqual(
      postings.map((p) => p.quantity.toString()),
      originalOrder,
    );
  });
});

describe("groupByWithSubAccounts edge cases", () => {
  beforeEach(() => {
    loadFixture("accounts");
  });

  it("returns empty list when no subaccounts have postings", () => {
    assert.deepEqual(
      groupByWithSubAccounts(
        Accounts["Assets:Archive"],
        timeMonth,
        5,
        MinDate,
        MaxDate,
      ),
      [],
    );
  });
});

describe("decodeImportedData", () => {
  it("returns plain text when encoding is omitted", async () => {
    const raw = '{"CAD":{"id":"CAD","decimals":2}}';
    assert.equal(await decodeImportedData(raw), raw);
  });

  it("decompresses gzip+base64 payload", async () => {
    const raw = JSON.stringify({
      CAD: { id: "CAD", name: "Canadian Dollar", decimals: 2 },
      note: "café € 日本語",
    });
    const encoded = gzipSync(Buffer.from(raw, "utf8")).toString("base64");
    assert.equal(
      await decodeImportedData(`\n${encoded}\n`, "gzip+base64"),
      raw,
    );
  });

  it("throws on unsupported encoding", async () => {
    await assert.rejects(
      () => decodeImportedData("abc", "brotli"),
      /Unsupported imported data encoding: brotli/,
    );
  });

  it("rejects on corrupt gzip payload", async () => {
    const notGzip = Buffer.from("not gzip data", "utf8").toString("base64");
    await assert.rejects(() => decodeImportedData(notGzip, "gzip+base64"));
  });
});

describe("filterAccounts", () => {
  beforeEach(() => {
    loadFixture("basic");
  });

  it("matches case-insensitively on relative and full names", () => {
    const root = Accounts.Assets;
    const all = root.allChildren();
    assert.equal(filterAccounts(all, root, "").length, all.length);
    assert.equal(filterAccounts(all, root, "   ").length, all.length);
    assert.deepEqual(
      filterAccounts(all, root, "check").map((a) => a.fullName),
      ["Assets:Bank:Checking"],
    );
    assert.deepEqual(
      filterAccounts(all, root, "SAVINGS").map((a) => a.fullName),
      ["Assets:Bank:Savings"],
    );
    assert.deepEqual(filterAccounts(all, root, "nomatch"), []);
  });
});
