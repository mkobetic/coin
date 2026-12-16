import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  Amount,
  Commodities,
  type Commodity,
  commodity,
  composeConversions,
  newConversion,
  Price,
  resetCommodities,
} from "../src/commodity";
import { dateToString, parseDate } from "../src/utils";
import { setupCommodities } from "./setup";

setupCommodities();

describe("amount", () => {
  const CAD = commodity`CAD`;
  const toStringCases: [number, string][] = [
    [0, "0.00 CAD"],
    [1, "0.01 CAD"],
    [-1, "-0.01 CAD"],
    [200, "2.00 CAD"],
    [-50, "-0.50 CAD"],
    [123456789, "1,234,567.89 CAD"],
    [-12345678, "-123,456.78 CAD"],
  ];
  for (const [idx, [i, expected]] of toStringCases.entries()) {
    it(`${idx}: toString ${i}`, () => {
      const amt = new Amount(i, CAD);
      assert.equal(amt.toString(), expected);
    });
  }

  const parseCases: [string, string][] = [
    ["25.00 CAD", "25.00 CAD"],
    ["25.0 CAD", "25.00 CAD"],
    ["25 CAD", "25.00 CAD"],
    ["-25 CAD", "-25.00 CAD"],
    ["0.1 CAD", "0.10 CAD"],
    ["-0.02834 CAD", "-0.02 CAD"],
    ["25.0330 CAD", "25.03 CAD"],
    ["25,033.5 CAD", "25,033.50 CAD"],
  ];
  for (const [idx, [input, expected]] of parseCases.entries()) {
    it(`${idx}: parse ${input}`, () => {
      assert.equal(Amount.parse(input).toString(), expected);
    });
  }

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

describe("price", () => {
  const toStringCases = [
    "CAD: 0.75 USD @ 2000-01-01",
    "USD: 1.33 CAD @ 2000-01-01",
    "USD: 0.99 EUR @ 2010-01-01",
  ];
  for (const input of toStringCases) {
    it(`toString ${input}`, () => {
      const price = Price.parse(input);
      assert.equal(price.toString(), input);
    });
  }

  const reverseCases: [string, string][] = [
    ["CAD: 0.75 USD", "USD: 1.33 CAD"],
    ["USD: 1.33 CAD", "CAD: 0.75 USD"],
  ];
  for (const [input, expected] of reverseCases) {
    it(`reverse ${input}`, () => {
      const price = Price.parse(input);
      const reversed = price.reverse().toString().split("@")[0].trim();
      assert.equal(reversed, expected);
    });
  }
});

describe("conversions", () => {
  it("composition", () => {
    const day = parseDate("2000-01-01");
    const dayString = dateToString(day);
    const cu = newConversion([Price.parse(`CAD: 0.75 USD @ ${dayString}`)]);
    const ue = newConversion([Price.parse(`USD: 0.90 EUR @ ${dayString}`)]);
    const ce = composeConversions(cu, ue);
    assert.equal(ce.direction, "CAD => USD => EUR");
    assert.equal(ce(day).toString(), "CAD: 0.68 EUR @ 2000-01-01");
    assert.throws(() => composeConversions(ue, cu));

    const ez = newConversion([Price.parse(`EUR: 25.00 CZK @ ${dayString}`)]);
    const cz = composeConversions(cu, composeConversions(ue, ez));
    assert.equal(cz.direction, "CAD => USD => EUR => CZK");
    assert.equal(cz(day).toString(), "CAD: 16.88 CZK @ 2000-01-01");
  });

  describe("amount conversions", () => {
    const day = parseDate("2000-01-01");
    function setupPriceGraph() {
      resetCommodities();
      setupCommodities();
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
