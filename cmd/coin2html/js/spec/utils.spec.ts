import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { Account, Posting, Transaction } from "../src/account";
import { Amount, commodity } from "../src/commodity";
import { decodeImportedData, topN } from "../src/utils";
import { setupCommodities } from "./setup";

setupCommodities();

describe("topN", () => {
  const CAD = commodity`CAD`;
  const t = new Transaction(new Date(), "test");
  const a = new Account("test", "test", CAD);
  const cases: [string, number, string][] = [
    [`2 CAD, 5 CAD, 3 CAD, 1 CAD, 4 CAD`, 2, `5.00 CAD, 4.00 CAD`],
    [`2 CAD, -5 CAD, -1 CAD, 4 CAD`, 3, `-5.00 CAD, 4.00 CAD, 2.00 CAD`],
  ];
  for (const [idx, [input, n, expected]] of cases.entries()) {
    it(`${idx}: ${input} top ${n}`, () => {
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
});
