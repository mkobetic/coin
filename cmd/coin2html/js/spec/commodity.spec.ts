import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  Amount,
  amount,
  Commodities,
  Commodity,
  commodity,
  composeConversions,
  loadCommodities,
  loadPrices,
  newConversion,
  Price,
  price,
  resetCommodities,
} from "../src/commodity";
import { dateToString, parseDate } from "../src/utils";
import { setupCommodities } from "./setup";

function setupExtendedCommodities() {
  resetCommodities();
  setupCommodities();
  Commodities.JPY = new Commodity("JPY", "Japanese Yen", 0, "");
  Commodities.SHRS = new Commodity("SHRS", "Shares", 4, "");
}

setupExtendedCommodities();

describe("amount", () => {
  beforeEach(() => {
    setupExtendedCommodities();
  });

  const toStringCases: [number, string, string][] = [
    [0, "CAD", "0.00 CAD"],
    [1, "CAD", "0.01 CAD"],
    [-1, "CAD", "-0.01 CAD"],
    [200, "CAD", "2.00 CAD"],
    [-50, "CAD", "-0.50 CAD"],
    [123456789, "CAD", "1,234,567.89 CAD"],
    [-12345678, "CAD", "-123,456.78 CAD"],
    [0, "JPY", "0 JPY"],
    [1000, "JPY", "1,000 JPY"],
    [-1234567, "JPY", "-1,234,567 JPY"],
    [1, "SHRS", "0.0001 SHRS"],
    [-5, "SHRS", "-0.0005 SHRS"],
    [1000, "SHRS", "0.1000 SHRS"],
  ];
  for (const [idx, [i, cid, expected]] of toStringCases.entries()) {
    it(`${idx}: toString ${i} ${cid}`, () => {
      const amt = new Amount(i, Commodities[cid]);
      assert.equal(amt.toString(), expected);
    });
  }

  it("formats without thousands separators when requested", () => {
    assert.equal(
      new Amount(123456789, Commodities.CAD).toString(false),
      "1234567.89 CAD",
    );
    assert.equal(
      new Amount(1234567, Commodities.JPY).toString(false),
      "1234567 JPY",
    );
  });

  const parseCases: [string, string][] = [
    ["25.00 CAD", "25.00 CAD"],
    ["25.0 CAD", "25.00 CAD"],
    ["25 CAD", "25.00 CAD"],
    ["-25 CAD", "-25.00 CAD"],
    ["0.1 CAD", "0.10 CAD"],
    ["-0.02834 CAD", "-0.02 CAD"],
    ["25.0330 CAD", "25.03 CAD"],
    ["25,033.5 CAD", "25,033.50 CAD"],
    ["1,234,567.89 CAD", "1,234,567.89 CAD"],
    ["1,000 JPY", "1,000 JPY"],
    ["-1,234,567 JPY", "-1,234,567 JPY"],
  ];
  for (const [idx, [input, expected]] of parseCases.entries()) {
    it(`${idx}: parse ${input}`, () => {
      assert.equal(Amount.parse(input).toString(), expected);
    });
  }

  it("rejects invalid amount strings and templates", () => {
    assert.throws(() => Amount.parse("100"), /Invalid amount/);
    assert.throws(() => Amount.parse("10 20 CAD"), /Invalid amount/);
    assert.throws(() => Amount.parse("abc CAD"), /Invalid amount/);
    assert.throws(() => Amount.parse("10.00 XYZ"), /unknown commodity XYZ/);
    assert.equal(amount`10.50 CAD`.toString(), "10.50 CAD");
    assert.throws(
      () => amount(["10 ", " CAD"] as unknown as TemplateStringsArray),
      /invalid amount template/,
    );
  });

  it("converts toNumber, compares signed/absolute, and reports sign/isZero", () => {
    assert.equal(Amount.parse("12.34 CAD").toNumber(), 12.34);
    assert.equal(Amount.parse("-0.05 CAD").toNumber(), -0.05);
    assert.equal(Amount.parse("0 CAD").toNumber(), 0);
    assert.equal(Amount.parse("1,500 JPY").toNumber(), 1500);
    assert.equal(Amount.parse("1.2500 SHRS").toNumber(), 1.25);

    const neg = Amount.parse("-5.00 CAD");
    const pos = Amount.parse("3.00 CAD");
    const zero = Amount.parse("0.00 CAD");
    assert.ok(neg.cmp(pos) < 0);
    assert.ok(pos.cmp(neg) > 0);
    assert.equal(pos.cmp(Amount.parse("3.00 CAD")), 0);
    assert.ok(neg.cmp(pos, true) > 0);
    assert.throws(
      () => pos.cmp(Amount.parse("3.00 USD")),
      /comparing different commodities/,
    );

    assert.equal(neg.sign, -1);
    assert.equal(zero.sign, 0);
    assert.equal(pos.sign, 1);
    assert.equal(zero.isZero, true);
    assert.equal(pos.isZero, false);
  });

  const reciprocalCases: [string, number, number][] = [
    ["4 CAD", 4, 2500],
    ["0.25 CAD", 4, 40000],
    ["4 CAD", 2, 25],
    ["0.25 CAD", 2, 400],
  ];
  for (const [idx, [input, decimals, expected]] of reciprocalCases.entries()) {
    it(`${idx}: reciprocal ${input}/${decimals}`, () => {
      assert.equal(Amount.parse(input).reciprocal(decimals), expected);
    });
  }
});

describe("commodity lookup and templates", () => {
  beforeEach(() => {
    setupExtendedCommodities();
  });

  it("finds known commodities and rejects unknown or interpolated templates", () => {
    assert.equal(commodity`CAD`, Commodities.CAD);
    assert.throws(() => Commodity.find("NOPE"), /unknown commodity NOPE/);
    assert.throws(
      () => commodity(["C", "D"] as unknown as TemplateStringsArray),
      /invalid commodity template/,
    );
  });

  it("loads commodities and prices from plain objects and rejects mismatched prices", () => {
    resetCommodities();
    loadCommodities({
      CAD: { id: "CAD", name: "Canadian Dollar", decimals: 2 },
      USD: { id: "USD", name: "US Dollar", decimals: 2 },
    });
    loadPrices([{ commodity: "USD", time: "2020/01/01", value: "1.30 CAD" }]);
    assert.equal(Commodities.USD.prices.length, 1);
    assert.equal(Commodities.CAD.prices.length, 1);

    assert.throws(
      () =>
        loadPrices([
          { commodity: "USD", time: "2020/01/01", value: "1.300 CAD" },
        ]),
      /doesn't match imported/,
    );
  });
});

describe("price", () => {
  beforeEach(() => {
    setupExtendedCommodities();
  });

  const toStringCases = [
    "CAD: 0.75 USD @ 2000-01-01",
    "USD: 1.33 CAD @ 2000-01-01",
    "USD: 0.99 EUR @ 2010-01-01",
  ];
  for (const input of toStringCases) {
    it(`toString ${input}`, () => {
      const p = Price.parse(input);
      assert.equal(p.toString(), input);
    });
  }

  const reverseCases: [string, string][] = [
    ["CAD: 0.75 USD", "USD: 1.33 CAD"],
    ["USD: 1.33 CAD", "CAD: 0.75 USD"],
  ];
  for (const [input, expected] of reverseCases) {
    it(`reverse ${input}`, () => {
      const p = Price.parse(input);
      const reversed = p.reverse().toString().split("@")[0].trim();
      assert.equal(reversed, expected);
    });
  }

  it("parses via price template and rejects malformed prices", () => {
    assert.equal(
      price`USD: 1.33 CAD @ 2020-01-01`.toString(),
      "USD: 1.33 CAD @ 2020-01-01",
    );
    assert.throws(() => Price.parse("USD 1.33 CAD"), /Invalid price/);
    assert.throws(
      () => price(["USD: ", " CAD"] as unknown as TemplateStringsArray),
      /invalid price template/,
    );
  });
});

describe("conversions", () => {
  beforeEach(() => {
    setupExtendedCommodities();
  });

  it("composition and error guards", () => {
    const day = parseDate("2000-01-01");
    const dayString = dateToString(day);
    assert.throws(
      () => newConversion([]),
      /cannot create conversion from empty price list/,
    );

    const cu = newConversion([Price.parse(`CAD: 0.75 USD @ ${dayString}`)]);
    const ue = newConversion([Price.parse(`USD: 0.90 EUR @ ${dayString}`)]);
    const ce = composeConversions(cu, ue);
    assert.equal(ce.direction, "CAD => USD => EUR");
    assert.equal(ce(day).toString(), "CAD: 0.68 EUR @ 2000-01-01");
    assert.throws(() => composeConversions(ue, cu));

    const ez = newConversion([Price.parse(`EUR: 25.00 CZK @ ${dayString}`)]);
    // left-associative composition with multi-step first argument must throw
    assert.throws(
      () => composeConversions(ce, ez),
      /cannot compose conversions/,
    );

    const cz = composeConversions(cu, composeConversions(ue, ez));
    assert.equal(cz.direction, "CAD => USD => EUR => CZK");
    assert.equal(cz(day).toString(), "CAD: 16.88 CZK @ 2000-01-01");
  });

  it("handles same-week prices, clamping, and unsorted commodity prices", () => {
    // Two prices within the same week (no weekly boundary between them)
    const sameWeek = newConversion([
      Price.parse("USD: 1.30 CAD @ 2020-01-06"),
      Price.parse("USD: 1.35 CAD @ 2020-01-08"),
    ]);
    assert.equal(
      sameWeek(parseDate("2020-01-08")).value.toString(),
      "1.30 CAD",
    );

    // Out-of-order prices are sorted by Commodity.conversions and clamped outside range
    const USD = Commodities.USD;
    USD.prices.push(
      Price.parse("USD: 1.50 CAD @ 2020-03-01"),
      Price.parse("USD: 1.20 CAD @ 2020-01-01"),
      Price.parse("USD: 1.20 CAD @ 2020-01-20"),
    );
    const conv = USD.conversions.get(Commodities.CAD);
    assert.ok(conv);
    assert.equal(conv(parseDate("2019-06-01")).value.toString(), "1.20 CAD");
    assert.equal(conv(parseDate("2020-06-01")).value.toString(), "1.50 CAD");
  });

  it("short-circuits same-commodity and zero conversions, and throws when disconnected", () => {
    const day = parseDate("2020-01-01");
    const amt = Amount.parse("10.00 CAD");
    assert.equal(Commodities.CAD.convert(amt, day), amt);

    // Zero converts across disconnected commodities without needing a price path
    const zeroJpy = Amount.parse("0 JPY");
    assert.equal(Commodities.CAD.convert(zeroJpy, day).toString(), "0.00 CAD");

    // Non-zero throws when disconnected
    assert.throws(
      () => Commodities.CAD.convert(Amount.parse("100 JPY"), day),
      /Cannot convert 100 JPY to CAD/,
    );
  });

  describe("amount conversions", () => {
    const day = parseDate("2000-01-01");
    function setupPriceGraph() {
      setupExtendedCommodities();
      const { CAD, USD, EUR, CZK } = Commodities;
      for (const [com, val, com2] of [
        [CAD, 75, USD],
        [USD, 90, EUR],
        [EUR, 2500, CZK],
        [CAD, 68, EUR],
      ] as [Commodity, number, Commodity][]) {
        const p = new Price(com, day, new Amount(val, com2), "");
        com.prices.push(p);
        com2.prices.push(p.reverse());
      }
    }

    beforeEach(() => {
      setupPriceGraph();
    });

    const addInCases: [number, string, number, string, string][] = [
      [350, "CAD", 350, "USD", "8.16 CAD"],
      [350, "USD", 350, "CAD", "6.13 USD"],
      [350, "EUR", 350, "USD", "6.65 EUR"],
      [350, "USD", 350, "EUR", "7.39 USD"],
      [350, "EUR", 3500, "CZK", "4.90 EUR"],
      [3500, "CZK", 350, "EUR", "122.50 CZK"],
      [350, "CAD", 350, "EUR", "8.65 CAD"],
      [350, "EUR", 350, "CAD", "5.88 EUR"],
      [3500, "CZK", 350, "CAD", "94.50 CZK"],
      [3500, "CZK", 350, "USD", "113.75 CZK"],
      [350, "CAD", 3500, "CZK", "5.60 CAD"],
      [350, "USD", 3500, "CZK", "4.90 USD"],
    ];
    for (const [idx, [fv, fc, tv, tc, exp]] of addInCases.entries()) {
      it(`${idx}: ${fv} ${fc} + ${tv} ${tc}`, () => {
        assert.equal(
          new Amount(fv, Commodities[fc])
            .addIn(new Amount(tv, Commodities[tc]), day)
            .toString(),
          exp,
        );
      });
    }

    const convertCases: [string, string, string][] = [
      ["CAD", "CZK", "17.00 CZK"],
      ["USD", "CZK", "22.50 CZK"],
      ["CZK", "USD", "0.04 USD"],
      ["CZK", "CAD", "0.06 CAD"],
    ];
    for (const [idx, [from, to, exp]] of convertCases.entries()) {
      it(`${idx}: ${from} -> ${to}`, () => {
        assert.equal(
          Commodities[to]
            .convert(new Amount(100, Commodities[from]), day)
            .toString(),
          exp,
        );
      });
    }

    const conversionCases: [string, string[]][] = [
      ["CAD", ["CAD => USD", "CAD => EUR", "CAD => EUR => CZK"]],
      ["USD", ["USD => CAD", "USD => EUR", "USD => EUR => CZK"]],
      ["EUR", ["EUR => USD", "EUR => CZK", "EUR => CAD"]],
      ["CZK", ["CZK => EUR", "CZK => EUR => USD", "CZK => EUR => CAD"]],
    ];
    for (const [idx, [c, exp]] of conversionCases.entries()) {
      it(`${idx}: ${c} conversions`, () => {
        // populate cached transitive conversions before inspecting
        for (const [from, to] of convertCases) {
          Commodities[to].convert(new Amount(100, Commodities[from]), day);
        }
        assert.deepEqual(
          [...Commodities[c].conversions.values()].map(
            (conv) => conv.direction,
          ),
          exp,
        );
      });
    }
  });
});
