import type { TimeInterval } from "d3-time";
import {
  Amount,
  Commodity,
  type importedCommodities,
  type importedPrices,
  loadCommodities,
  loadPrices,
  resetCommodities,
} from "./commodity";
import {
  type AccountBalanceAndTotal,
  type AccountPostingGroups,
  dateToString,
  groupBy,
  parseDate,
  trimToDateRange,
} from "./utils";

/**
 * Explicit filter parameters for account tree queries so domain methods remain
 * pure and independent of UI state. When `asOf` is omitted, closed dates are
 * ignored and all non-excluded descendants are returned.
 */
export type AccountFilterOptions = {
  asOf?: Date;
  includeClosed?: boolean;
  exclude?: Account[];
};

/**
 *  Account, Posting and Transaction
 */

export class Account {
  children: Account[] = [];
  postings: Posting[] = [];
  constructor(
    readonly name: string,
    readonly fullName: string,
    readonly commodity: Commodity,
    readonly parent?: Account,
    readonly closed?: Date,
    readonly location?: string,
  ) {
    if (parent) {
      parent.children.push(this);
    }
  }
  allChildren(options: AccountFilterOptions = {}): Account[] {
    const { asOf, includeClosed = false, exclude = [] } = options;
    return this.children.reduce(
      (total: Account[], acc: Account) =>
        (includeClosed || !asOf || !acc.isClosed(asOf)) &&
        !exclude.includes(acc)
          ? total.concat([acc, ...acc.allChildren(options)])
          : total,
      [],
    );
  }
  withAllChildren(options: AccountFilterOptions = {}): Account[] {
    return [this, ...this.allChildren(options)];
  }
  balanceAt(date: Date): Amount {
    const p = this.postings.findLast(
      (p) => p.transaction.posted.getTime() <= date.getTime(),
    );
    return p ? p.balance : new Amount(0, this.commodity);
  }
  toString(): string {
    return this.fullName;
  }
  // child name with this account's name prefix stripped
  relativeName(child: Account): string {
    return child.fullName.slice(this.fullName.length);
  }
  withAllChildPostings(
    from: Date,
    to: Date,
    options: { exclude?: Account[]; includeClosed?: boolean } = {},
  ): Posting[] {
    return this.withAllChildren({
      asOf: to,
      includeClosed: options.includeClosed,
      exclude: options.exclude,
    })
      .flatMap((acc) => trimToDateRange(acc.postings, from, to))
      .sort(
        (a, b) =>
          a.transaction.posted.getTime() - b.transaction.posted.getTime(),
      );
  }
  withAllChildPostingGroups(
    from: Date,
    to: Date,
    groupKey: TimeInterval,
    options: { exclude?: Account[]; includeClosed?: boolean } = {},
  ): AccountPostingGroups[] {
    let accounts = this.allChildren({
      asOf: to,
      includeClosed: options.includeClosed,
      exclude: options.exclude,
    });
    accounts.unshift(this);
    // drop accounts with no postings
    accounts = accounts.filter((a) => a.postings.length > 0);
    return accounts.map((acc) => ({
      account: acc,
      groups: groupBy(
        trimToDateRange(acc.postings, from, to),
        groupKey,
        (p) => p.transaction.posted,
        acc.commodity,
        from,
        to,
      ),
    }));
  }
  withAllChildBalances(
    date: Date,
    options: { exclude?: Account[]; includeClosed?: boolean } = {},
  ): AccountBalanceAndTotal[] {
    const { exclude = [], includeClosed = false } = options;
    let balances: AccountBalanceAndTotal[] = [];
    const balance = this.balanceAt(date);
    const total = Amount.clone(balance);
    for (const child of this.children) {
      if (!includeClosed && child.isClosed(date)) continue;
      if (exclude.includes(child)) continue;
      const childBalances = child.withAllChildBalances(date, options);
      balances = balances.concat(childBalances);
      total.addIn(childBalances[0].total, date);
    }
    return [{ account: this, balance, total }, ...balances];
  }
  withAllParents(): Account[] {
    return this.parent ? this.parent.withAllParents().concat(this) : [this];
  }
  getRootAccount(): Account {
    return this.parent ? this.parent.getRootAccount() : this;
  }
  isParentOf(a: Account): boolean {
    if (!a.parent) return false;
    if (a.parent == this) return true;
    return this.isParentOf(a.parent);
  }
  isClosed(date: Date): boolean {
    return (
      (this.closed && this.closed <= date) ||
      this.parent?.isClosed(date) ||
      false
    );
  }
  depthFrom(parent: Account): number {
    if (parent == this) return 0;
    if (!this.parent) return -1;
    const depth = this.parent.depthFrom(parent);
    return depth < 0 ? depth : depth + 1;
  }
}

export interface Tags {
  [key: string]: string;
}

export class Posting {
  constructor(
    readonly transaction: Transaction,
    readonly account: Account,
    readonly quantity: Amount,
    readonly balance: Amount,
    readonly balance_asserted?: boolean,
    readonly notes?: string[],
    readonly tags?: Tags,
  ) {
    transaction.postings.push(this);
    account.postings.push(this);
  }
  toString(): string {
    const asserted = this.balance_asserted
      ? ` = ${this.balance.toString()}`
      : "";
    return `${this.account.fullName} ${this.quantity.toString()}${asserted}`;
  }
}

export class Transaction {
  postings: Posting[] = [];
  constructor(
    readonly posted: Date,
    readonly description: string,
    readonly notes?: string[],
    readonly code?: string,
    readonly location?: string,
  ) {}
  toString(): string {
    return `${dateToString(this.posted)} ${this.description}`;
  }
  // return the other posting in this transaction
  // less clear in multi-posting transactions
  // return first posting that isn't notThis and has the opposite sign
  other(notThis: Posting): Posting {
    const notThisSign = notThis.quantity.sign;
    for (const p of this.postings) {
      if (p != notThis && (p.quantity.sign != notThisSign || notThisSign == 0))
        return p;
    }
    throw new Error(`No other posting? ${notThis}`);
  }
}

export type importedAccounts = Record<
  string,
  {
    name: string;
    fullName: string;
    description?: string;
    commodity: string;
    parent?: string;
    closed?: string;
    code?: string;
    location?: string;
  }
>;
export type importedTransactions = {
  posted: string;
  description: string;
  location?: string;
  postings: {
    account: string;
    balance: string;
    balance_asserted?: boolean;
    quantity: string;
    notes?: string[];
    tags?: Tags;
  }[];
  notes?: string[];
  code?: string;
  tags?: Tags;
}[];

export type importedJournal = {
  commodities: importedCommodities;
  prices?: importedPrices;
  accounts: importedAccounts;
  transactions?: importedTransactions;
};

// min and max transaction date from the dataset
export let MinDate = new Date();
export let MaxDate = new Date(0);

export const Accounts: Record<string, Account> = {};
export const Roots: Account[] = [];

export function resetAccounts() {
  for (const key of Object.keys(Accounts)) {
    delete Accounts[key];
  }
  Roots.length = 0;
  MinDate = new Date();
  MaxDate = new Date(0);
}

export function resetJournal() {
  resetAccounts();
  resetCommodities();
}

export function loadJournal(source: string | importedJournal) {
  const journal =
    typeof source === "string"
      ? (JSON.parse(source) as importedJournal)
      : source;
  loadCommodities(journal.commodities);
  if (journal.prices) loadPrices(journal.prices);
  loadAccounts(journal.accounts);
  if (journal.transactions) loadTransactions(journal.transactions);
}

export function loadAccounts(source: string | importedAccounts) {
  const imported =
    typeof source === "string"
      ? (JSON.parse(source) as importedAccounts)
      : source;
  for (const impAccount of Object.values(imported)) {
    if (impAccount.name == "Root") continue;
    const parent = impAccount.parent ? Accounts[impAccount.parent] : undefined;
    const account = new Account(
      impAccount.name,
      impAccount.fullName,
      Commodity.find(impAccount.commodity),
      parent,
      impAccount.closed ? parseDate(impAccount.closed) : undefined,
      impAccount.location,
    );
    Accounts[account.fullName] = account;
    if (!parent) {
      Roots.push(account);
    }
  }
}

export function loadTransactions(source: string | importedTransactions) {
  const imported =
    typeof source === "string"
      ? (JSON.parse(source) as importedTransactions)
      : source;
  if (!imported || imported.length === 0) return;
  for (const impTransaction of Object.values(imported)) {
    const posted = parseDate(impTransaction.posted);
    if (posted < MinDate) MinDate = posted;
    if (MaxDate < posted) MaxDate = posted;
    const transaction = new Transaction(
      posted,
      impTransaction.description,
      impTransaction.notes,
      impTransaction.code,
      impTransaction.location,
    );
    for (const impPosting of impTransaction.postings) {
      const account = Accounts[impPosting.account];
      if (!account) {
        throw new Error(`Unknown account: ${impPosting.account}`);
      }
      const quantity = Amount.parse(impPosting.quantity);
      const balance = Amount.parse(impPosting.balance);
      new Posting(
        transaction,
        account,
        quantity,
        balance,
        impPosting.balance_asserted ?? false,
        impPosting.notes,
        impPosting.tags,
      );
    }
  }
  MinDate = new Date(MinDate.getFullYear(), 0, 1);
  MaxDate = new Date(MaxDate.getFullYear(), 11, 31);
}
