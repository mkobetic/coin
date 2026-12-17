/**
 * Pure URL hash serialization for bookmarkable views and browser Back/Forward.
 *
 * Uses `location.hash` + `URLSearchParams` (rather than `history.pushState`
 * path URLs) so navigation history works reliably when the single-file viewer
 * is opened directly from a `file://` URL.
 */
import type { Account } from "./account";
import type { AppState } from "./state";
import { dateToString, parseDate } from "./utils";

export type HashStateParams = {
  account?: string;
  view?: string;
  from?: string;
  to?: string;
  closed?: boolean;
};

export type HashDefaults = {
  account: string;
  view: string;
  from: string;
  to: string;
  closed: boolean;
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Encodes navigation fields into a `#key=value` hash string, omitting any
 * fields that match `defaults` so the initial landing URL stays clean.
 */
export function encodeHash(
  state: HashStateParams,
  defaults?: Partial<HashDefaults>,
): string {
  const params = new URLSearchParams();
  if (state.account && state.account !== defaults?.account) {
    params.set("account", state.account);
  }
  if (state.view && state.view !== defaults?.view) {
    params.set("view", state.view);
  }
  if (state.from && state.from !== defaults?.from) {
    params.set("from", state.from);
  }
  if (state.to && state.to !== defaults?.to) {
    params.set("to", state.to);
  }
  if (
    state.closed !== undefined &&
    state.closed !== (defaults?.closed ?? false)
  ) {
    params.set("closed", state.closed ? "1" : "0");
  }
  const encoded = params.toString();
  return encoded ? `#${encoded}` : "";
}

/**
 * Parses a URL hash fragment into partial navigation params, silently dropping
 * malformed dates or unknown keys so stale/hand-edited bookmarks degrade safely.
 */
export function decodeHash(hash: string): HashStateParams {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return {};
  const params = new URLSearchParams(raw);
  const result: HashStateParams = {};

  const account = params.get("account");
  if (account) result.account = account;

  const view = params.get("view");
  if (view) result.view = view;

  const from = params.get("from");
  if (from && ISO_DATE_RE.test(from)) result.from = from;

  const to = params.get("to");
  if (to && ISO_DATE_RE.test(to)) result.to = to;

  const closed = params.get("closed");
  if (closed === "1" || closed === "true") result.closed = true;
  else if (closed === "0" || closed === "false") result.closed = false;

  return result;
}

export function stateToHash(
  state: Readonly<AppState>,
  defaults?: Partial<HashDefaults>,
): string {
  return encodeHash(
    {
      account: state.SelectedAccount.fullName,
      view: state.SelectedView,
      from: dateToString(state.StartDate),
      to: dateToString(state.EndDate),
      closed: state.ShowClosedAccounts,
    },
    defaults,
  );
}

/**
 * Resolves raw hash params against the loaded journal, falling back to safe
 * defaults for missing/unknown accounts and clamping inverted date ranges.
 */
export function resolveHashNavigation(
  hash: string,
  options: {
    accounts: Record<string, Account>;
    defaultAccount: Account;
    minDate: Date;
    maxDate: Date;
  },
): {
  account: Account;
  view?: string;
  startDate: Date;
  endDate: Date;
  showClosedAccounts: boolean;
} {
  const parsed = decodeHash(hash);
  const account =
    (parsed.account ? options.accounts[parsed.account] : undefined) ??
    options.defaultAccount;
  const startDate = parsed.from
    ? parseDate(parsed.from)
    : new Date(options.minDate);
  let endDate = parsed.to ? parseDate(parsed.to) : new Date(options.maxDate);
  if (endDate < startDate) {
    endDate = new Date(startDate);
  }
  return {
    account,
    view: parsed.view,
    startDate,
    endDate,
    showClosedAccounts: parsed.closed ?? false,
  };
}
