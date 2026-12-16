import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { type Account, Accounts } from "../src/account";
import { Amount, Commodity } from "../src/commodity";
import {
  type AccountPostingGroups,
  groupByWithSubAccounts,
  parseDate,
  topN,
} from "../src/utils";
import { Aggregation, State } from "../src/views";
import { FIXTURES_DIR, loadFixture } from "./setup";

type Stanza = {
  cmd: string;
  expected: string;
  startLine: number; // 0-based index of "test ..." line
  endLine: number; // 0-based index of "end test" line
};

function parseStanzas(content: string): { lines: string[]; stanzas: Stanza[] } {
  const lines = content.split("\n");
  const stanzas: Stanza[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = /^test\s+(.+)$/.exec(lines[i]);
    if (!match) continue;
    const cmd = match[1].trim();
    const startLine = i;
    const body: string[] = [];
    i++;
    while (i < lines.length && lines[i] !== "end test") {
      body.push(lines[i]);
      i++;
    }
    if (i >= lines.length) {
      throw new Error(`Unterminated test stanza at line ${startLine + 1}`);
    }
    stanzas.push({
      cmd,
      expected: body.join("\n"),
      startLine,
      endLine: i,
    });
  }
  return { lines, stanzas };
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}/${m}/${day}`;
}

function formatTable(rows: string[][], rightAlign: boolean[]): string {
  if (rows.length === 0) return "";
  const widths = rows[0].map((_, col) =>
    Math.max(...rows.map((r) => r[col].length)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, col) =>
          rightAlign[col]
            ? cell.padStart(widths[col])
            : cell.padEnd(widths[col]),
        )
        .join(" | ")
        .trimEnd(),
    )
    .join("\n");
}

function mustAccount(name: string): Account {
  const acc = Accounts[name];
  if (!acc) throw new Error(`Unknown account: ${name}`);
  return acc;
}

function parsePeriod(periodStr: string) {
  const intervalMap: Record<string, keyof typeof Aggregation> = {
    weekly: "Weekly",
    monthly: "Monthly",
    quarterly: "Quarterly",
    yearly: "Yearly",
  };
  const key = intervalMap[periodStr];
  const interval = key ? Aggregation[key] : null;
  if (!interval) throw new Error(`Unknown period: ${periodStr}`);
  return interval;
}

function formatAccountGroups(accountGroups: AccountPostingGroups[]): string {
  return accountGroups
    .map((ag) => {
      const rows = ag.groups.map((g) => [
        `  ${formatDate(g.date)}`,
        g.sum.toString(),
        g.total.toString(),
        g.balance.toString(),
      ]);
      return `${ag.account?.fullName ?? "Other"}\n${formatTable(rows, [false, true, true, true])}`;
    })
    .join("\n");
}

function runCommand(cmdLine: string): string {
  const args = cmdLine.split(/\s+/);
  const op = args.shift();
  switch (op) {
    case "balances": {
      let showClosed = false;
      const exclude: Account[] = [];
      while (args[0]?.startsWith("-")) {
        const flag = args.shift();
        if (flag === "-c") showClosed = true;
        else if (flag === "-x") exclude.push(mustAccount(args.shift() ?? ""));
        else throw new Error(`Unknown balances flag: ${flag}`);
      }
      const [dateStr, acctName] = args;
      const date = parseDate(dateStr);
      State.ShowClosedAccounts = showClosed;
      State.EndDate = date;
      const rows = mustAccount(acctName)
        .withAllChildBalances(date, exclude)
        .map((r) => [
          r.account.fullName,
          r.balance.toString(),
          r.total.toString(),
        ]);
      return formatTable(rows, [false, true, true]);
    }
    case "children": {
      let showClosed = false;
      const exclude: Account[] = [];
      while (args[0]?.startsWith("-")) {
        const flag = args.shift();
        if (flag === "-c") showClosed = true;
        else if (flag === "-x") exclude.push(mustAccount(args.shift() ?? ""));
        else throw new Error(`Unknown children flag: ${flag}`);
      }
      const [endStr, acctName] = args;
      State.ShowClosedAccounts = showClosed;
      State.EndDate = parseDate(endStr);
      return mustAccount(acctName)
        .allChildren(exclude)
        .map((a) => a.fullName)
        .join("\n");
    }
    case "postings": {
      const exclude: Account[] = [];
      while (args[0]?.startsWith("-")) {
        const flag = args.shift();
        if (flag === "-x") exclude.push(mustAccount(args.shift() ?? ""));
        else throw new Error(`Unknown postings flag: ${flag}`);
      }
      const [fromStr, toStr, acctName] = args;
      State.ShowClosedAccounts = false;
      const from = parseDate(fromStr);
      const to = parseDate(toStr);
      State.StartDate = from;
      State.EndDate = to;
      const rows = mustAccount(acctName)
        .withAllChildPostings(from, to, exclude)
        .map((p) => [
          formatDate(p.transaction.posted),
          p.account.fullName,
          p.transaction.description,
          p.quantity.toString(),
          p.balance.toString() + (p.balance_asserted ? " *" : ""),
        ]);
      return formatTable(rows, [false, false, false, true, true]);
    }
    case "groups": {
      const [periodStr, fromStr, toStr, acctName] = args;
      const interval = parsePeriod(periodStr);
      const from = parseDate(fromStr);
      const to = parseDate(toStr);
      State.ShowClosedAccounts = false;
      State.StartDate = from;
      State.EndDate = to;
      const accountGroups = mustAccount(acctName).withAllChildPostingGroups(
        from,
        to,
        interval,
      );
      return formatAccountGroups(accountGroups);
    }
    case "subgroups": {
      let negated = false;
      let maxAccounts = 5;
      const exclude: Account[] = [];
      while (args[0]?.startsWith("-")) {
        const flag = args.shift();
        if (flag === "-n") negated = true;
        else if (flag === "-m")
          maxAccounts = Number.parseInt(args.shift() ?? "", 10);
        else if (flag === "-x") exclude.push(mustAccount(args.shift() ?? ""));
        else throw new Error(`Unknown subgroups flag: ${flag}`);
      }
      const [periodStr, fromStr, toStr, acctName] = args;
      const interval = parsePeriod(periodStr);
      const from = parseDate(fromStr);
      const to = parseDate(toStr);
      State.ShowClosedAccounts = false;
      State.StartDate = from;
      State.EndDate = to;
      const accountGroups = groupByWithSubAccounts(
        mustAccount(acctName),
        interval,
        maxAccounts,
        { negated, exclude },
      );
      return formatAccountGroups(accountGroups);
    }
    case "top": {
      const [nStr, commodityId, fromStr, toStr, acctName] = args;
      const from = parseDate(fromStr);
      const to = parseDate(toStr);
      State.ShowClosedAccounts = false;
      State.StartDate = from;
      State.EndDate = to;
      const rows = topN(
        mustAccount(acctName).withAllChildPostings(from, to),
        Number.parseInt(nStr, 10),
        Commodity.find(commodityId),
      ).map((p) => [
        formatDate(p.transaction.posted),
        p.account.fullName,
        p.transaction.description,
        p.quantity.toString(),
      ]);
      return formatTable(rows, [false, false, false, true]);
    }
    case "convert": {
      const [dateStr, amtStr, fromId, toId] = args;
      const date = parseDate(dateStr);
      const amt = Amount.parse(`${amtStr} ${fromId}`);
      const to = Commodity.find(toId);
      const conv = amt.commodity.findConversion(to);
      if (!conv) throw new Error(`No conversion from ${fromId} to ${toId}`);
      return `${amt.convertTo(conv(date)).toString()} (${conv.direction})`;
    }
    default:
      throw new Error(`Unknown fixture command: ${op}`);
  }
}

function updateFixtureFile(
  filePath: string,
  lines: string[],
  updates: { stanza: Stanza; actual: string }[],
) {
  const out: string[] = [];
  let cursor = 0;
  for (const { stanza, actual } of updates) {
    out.push(...lines.slice(cursor, stanza.startLine + 1));
    if (actual.length > 0) {
      out.push(actual);
    }
    cursor = stanza.endLine;
  }
  out.push(...lines.slice(cursor));
  fs.writeFileSync(filePath, out.join("\n"), "utf8");
}

const fixtureFiles = fs
  .readdirSync(FIXTURES_DIR)
  .filter((f) => f.endsWith(".test"))
  .sort();

describe("fixtures", () => {
  for (const file of fixtureFiles) {
    const name = file.replace(/\.test$/, "");
    const filePath = path.join(FIXTURES_DIR, file);
    const { lines, stanzas } = parseStanzas(fs.readFileSync(filePath, "utf8"));

    describe(file, () => {
      const updates: { stanza: Stanza; actual: string }[] = [];

      for (const stanza of stanzas) {
        it(`L${stanza.startLine + 1}: ${stanza.cmd}`, () => {
          loadFixture(name);
          const actual = runCommand(stanza.cmd);
          if (stanza.expected === "") {
            updates.push({ stanza, actual });
            updateFixtureFile(filePath, lines, updates);
            return;
          }
          assert.equal(actual, stanza.expected);
        });
      }
    });
  }
});
