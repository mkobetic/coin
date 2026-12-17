import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadJournal, resetJournal } from "../src/account";
import { Commodities, Commodity } from "../src/commodity";

export const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../spec/fixtures",
);

export function setupCommodities() {
  for (const [id, decimals] of Object.entries({
    USD: 2,
    CAD: 2,
    EUR: 2,
    CZK: 2,
  }))
    if (!Commodities[id]) Commodities[id] = new Commodity(id, id, decimals, "");
}

export function loadFixture(name: string) {
  resetJournal();
  const jsonPath = path.join(FIXTURES_DIR, `${name}.json`);
  loadJournal(fs.readFileSync(jsonPath, "utf8"));
}
