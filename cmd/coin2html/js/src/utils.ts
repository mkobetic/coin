import { type TimeInterval, timeMonth, timeWeek, timeYear } from "d3-time";
import type { Account, Posting } from "./account";
import { Amount, type Commodity } from "./commodity";

export const Aggregation = {
  None: null,
  Weekly: timeWeek,
  Monthly: timeMonth,
  Quarterly: timeMonth.every(3),
  Yearly: timeYear,
};

export enum AggregationStyle {
  Flows = "Flows", // sum of flows for the period
  Balances = "Balances", // balance at the end of the period
}

export function parseDate(input: string): Date {
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(input.trim());
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(input);
}

export function dateToString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function decodeImportedData(
  text: string,
  encoding?: string,
): Promise<string> {
  if (!encoding) return text;
  if (encoding !== "gzip+base64") {
    throw new Error(`Unsupported imported data encoding: ${encoding}`);
  }
  const binary = atob(text.trim());
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export function trimToDateRange(postings: Posting[], start: Date, end: Date) {
  const from = postings.findIndex((p) => p.transaction.posted >= start);
  if (from < 0) return [];
  const to = postings.findIndex((p) => p.transaction.posted > end);
  if (to < 0) return postings.slice(from);
  return postings.slice(from, to);
}

export type AccountBalanceAndTotal = {
  account: Account;
  balance: Amount;
  total: Amount;
};

// single entry of a list of postings grouped by some key (week,month,...)
export type PostingGroup = {
  date: Date;
  postings: Posting[];
  sum: Amount; // sum of posting amounts
  total: Amount; // running total across an array of groups
  balance: Amount; // balance of last posting in the group (or previous balance if the group is empty)
};

export function balanceOrSum(g: PostingGroup, style: AggregationStyle) {
  return style == AggregationStyle.Flows ? g.sum : g.balance;
}

export function groupBy(
  postings: Posting[],
  groupBy: TimeInterval,
  date: (p: Posting) => Date,
  commodity: Commodity,
  start: Date,
  end: Date,
): PostingGroup[] {
  const groups = new Map<string, Posting[]>();
  for (const p of postings) {
    const k = dateToString(groupBy(date(p)));
    const group = groups.get(k);
    group ? group.push(p) : groups.set(k, [p]);
  }
  const total = new Amount(0, commodity);
  let balance = new Amount(0, commodity);
  return groupBy.range(start, end).map((date) => {
    let postings = groups.get(dateToString(date));
    const sum = new Amount(0, commodity);
    if (!postings || postings.length == 0) {
      postings = [];
    } else {
      postings.forEach((p) => {
        sum.addIn(p.quantity, date);
      });
      total.addIn(sum, date);
      balance = Amount.clone(postings[postings.length - 1].balance);
    }
    return { date, postings, sum, total: Amount.clone(total), balance };
  });
}

export function topN(
  postings: Posting[],
  n: number,
  commodity: Commodity,
): Posting[] {
  const top = [...postings];
  top.sort((a, b) =>
    commodity
      .convert(b.quantity, b.transaction.posted)
      .cmp(commodity.convert(a.quantity, a.transaction.posted), true),
  );
  return top.slice(0, n);
}

// list of groups for an account
export type AccountPostingGroups = {
  account?: Account;
  groups: PostingGroup[];
};

// Take an array of account posting groups and total them all.
function sumAll(
  groups: AccountPostingGroups[],
  commodity: Commodity,
): AccountPostingGroups {
  const total = [];
  for (let i = 0; i < groups[0].groups.length; i++) {
    const g: PostingGroup = {
      date: groups[0].groups[i].date,
      postings: [],
      sum: new Amount(0, commodity),
      total: new Amount(0, commodity),
      balance: new Amount(0, commodity),
    };
    groups.forEach((gs) => {
      const g2 = gs.groups[i];
      if (g.date.getTime() != g2.date.getTime())
        throw new Error("date mismatch totaling groups");
      g.postings.push(...g2.postings);
      g.sum.addIn(g2.sum, g.date);
      g.total.addIn(g2.total, g.date);
      g.balance.addIn(g2.balance, g.date);
    });
    total.push(g);
  }
  return { groups: total };
}

export function groupByWithSubAccounts(
  account: Account,
  groupKey: TimeInterval,
  maxAccounts: number,
  start: Date,
  end: Date,
  options?: {
    negated?: boolean;
    exclude?: Account[];
    includeClosed?: boolean;
  },
) {
  const opts = {
    negated: false,
    exclude: [] as Account[],
    includeClosed: false,
  }; // default
  Object.assign(opts, options);
  // get all account group lists
  const groups = account.withAllChildPostingGroups(start, end, groupKey, {
    exclude: opts.exclude,
    includeClosed: opts.includeClosed,
  });
  // compute average for each account
  const averages = groups.map((g, i) => {
    const lastGroup = last(g.groups);
    return {
      index: i,
      avg: lastGroup
        ? account.commodity
            .convert(lastGroup.total, lastGroup.date)
            .toNumber() / g.groups.length
        : 0,
    };
  });
  // sort by average and pick top accounts
  averages.sort((a, b) => (opts.negated ? a.avg - b.avg : b.avg - a.avg));
  const top = averages.slice(0, maxAccounts).map((avg) => groups[avg.index]);
  // if there's more accounts than maxAccounts, total the rest into an Other list
  if (averages.length > maxAccounts) {
    // total the rest into other
    const other = sumAll(
      averages.slice(maxAccounts - 1).map((avg) => groups[avg.index]),
      account.commodity,
    );
    // replace last with other
    top.pop();
    top.push(other);
  }
  return top;
}

export function last<T>(list: T[]): T | undefined {
  if (list.length == 0) return undefined;
  return list[list.length - 1];
}

/**
 * Case-insensitive substring filter for the sidebar account list, matching
 * against both the relative name under `root` and the full account path.
 */
export function filterAccounts(
  accounts: Account[],
  root: Account,
  query: string,
): Account[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return accounts;
  return accounts.filter(
    (acc) =>
      root.relativeName(acc).toLowerCase().includes(normalized) ||
      acc.fullName.toLowerCase().includes(normalized),
  );
}

export function shortenAccountName(name: string, size: number) {
  if (name.length <= size) return name;
  const parts = name.split(":");
  let over = name.length - size;
  for (let i = 0; over > 0 && i < parts.length; i++) {
    const l = parts[i].length;
    if (l == 0) continue;
    const drop = Math.min(over, l - 1);
    parts[i] = parts[i].slice(0, l - drop);
    over -= drop;
  }
  return parts.join(":");
}
