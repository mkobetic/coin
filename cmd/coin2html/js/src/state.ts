/**
 * Pure centralized UI state store for the viewer.
 *
 * All UI mutations flow through action methods on `createStore()`, which
 * enforce cross-field invariants (valid view for root, non-"None" aggregation
 * for chart views, auto-closing the Details dialog on navigation) and emit a
 * minimal set of invalidated `UIRegion`s so the shell only re-renders what
 * actually changed. This module intentionally has no DOM or view imports.
 */
import type { Account } from "./account";
import { type Aggregation, AggregationStyle, type PostingGroup } from "./utils";

export type UIRegion =
  "sidebar" | "header" | "viewControls" | "viewBody" | "details";

export type DetailsState = {
  group: PostingGroup;
  withSubaccounts: boolean;
};

export type ViewOptions = {
  ShowSubAccounts: boolean;
  ExcludeSubAccounts: Account[];
  ShowNotes: boolean;
  Aggregate: keyof typeof Aggregation;
  AggregatedSubAccountMax: number;
  AggregationStyle: AggregationStyle;
  ShowLocation: boolean;
  BalanceDepth: number;
};

export type AppState = {
  // Initialized once journal data is loaded via store.init()
  SelectedAccount: Account;
  AccountListRoot: Account;
  SelectedView: string;
  StartDate: Date;
  EndDate: Date;
  ShowClosedAccounts: boolean;
  View: ViewOptions;
  Details: DetailsState | null;
};

export type ViewActions = {
  selectAccount(account: Account, options?: { rerootSidebar?: boolean }): void;
  setViewOption(patch: Partial<ViewOptions>): void;
  excludeSubAccount(account: Account): void;
  includeSubAccount(account: Account): void;
  openDetails(group: PostingGroup, withSubaccounts?: boolean): void;
};

/**
 * View metadata interface injected by the registry so `state.ts` can enforce
 * view-availability and aggregation invariants without importing view modules
 * (avoiding circular dependencies).
 */
export type ViewPolicy = {
  availableViews(rootName: string): string[];
  requiresAggregation(viewId: string): boolean;
};

export type StateListener = (
  regions: ReadonlySet<UIRegion>,
  state: Readonly<AppState>,
) => void;

const DEFAULT_CATEGORY_VIEWS = [
  "Balances",
  "Register",
  "Balances - Chart",
  "Aggregated Register - Chart",
];

const BASIC_CATEGORY_VIEWS = ["Balances", "Register"];

const FULL_VIEW_ROOTS = new Set([
  "Assets",
  "Liabilities",
  "Income",
  "Expenses",
]);

export const DefaultViewPolicy: ViewPolicy = {
  availableViews(rootName: string): string[] {
    return FULL_VIEW_ROOTS.has(rootName)
      ? DEFAULT_CATEGORY_VIEWS
      : BASIC_CATEGORY_VIEWS;
  },
  requiresAggregation(viewId: string): boolean {
    return viewId === "Aggregated Register - Chart";
  },
};

export function defaultState(): AppState {
  return {
    SelectedAccount: undefined as unknown as Account,
    AccountListRoot: undefined as unknown as Account,
    SelectedView: "Balances",
    StartDate: new Date(),
    EndDate: new Date(),
    ShowClosedAccounts: false,
    View: {
      ShowSubAccounts: false,
      ExcludeSubAccounts: [] as Account[],
      ShowNotes: false,
      Aggregate: "None" as keyof typeof Aggregation,
      AggregatedSubAccountMax: 5,
      AggregationStyle: AggregationStyle.Flows as AggregationStyle,
      ShowLocation: false,
      BalanceDepth: 3,
    },
    Details: null,
  };
}

/**
 * Chooses a readable aggregation bucket size for a given date span so charts
 * and aggregated tables neither overcrowd with weekly bars over multi-year
 * spans nor collapse short windows into a single yearly bar.
 */
export function aggregationForTimeRange(
  startDate: Date,
  endDate: Date,
): Exclude<keyof typeof Aggregation, "None"> {
  const days =
    (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24);
  if (days < 180) return "Weekly";
  if (days < 3 * 180) return "Monthly";
  if (days < 5 * 365) return "Quarterly";
  return "Yearly";
}

export function updateAggregationForTimeRange(state: AppState): void {
  if (state.View.Aggregate == "None") return;
  state.View.Aggregate = aggregationForTimeRange(
    state.StartDate,
    state.EndDate,
  );
}

export type AppStore = ReturnType<typeof createStore>;

export function createStore(policy: ViewPolicy = DefaultViewPolicy) {
  const state: AppState = defaultState();
  const listeners = new Set<StateListener>();

  const emit = (regions: UIRegion[]) => {
    const dirty = new Set<UIRegion>(regions);
    for (const listener of listeners) {
      listener(dirty, state);
    }
    return dirty;
  };

  const ensureValidViewForRoot = (rootName: string) => {
    const available = policy.availableViews(rootName);
    if (!available.includes(state.SelectedView)) {
      state.SelectedView = available[0];
    }
    ensureAggregationInvariant();
  };

  const ensureAggregationInvariant = () => {
    if (
      policy.requiresAggregation(state.SelectedView) &&
      state.View.Aggregate == "None"
    ) {
      state.View.Aggregate = aggregationForTimeRange(
        state.StartDate,
        state.EndDate,
      );
    }
  };

  const store = {
    get state(): Readonly<AppState> {
      return state;
    },

    subscribe(listener: StateListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset(): void {
      Object.assign(state, defaultState());
    },

    init(params: {
      account: Account;
      view?: string;
      startDate: Date;
      endDate: Date;
      showClosedAccounts?: boolean;
    }): ReadonlySet<UIRegion> {
      Object.assign(state, defaultState());
      state.SelectedAccount = params.account;
      // Anchor the sidebar to the category root (not a leaf account) so deep
      // links like `#account=Expenses:Food` still show sibling accounts.
      state.AccountListRoot = params.account.getRootAccount();
      state.StartDate = params.startDate;
      state.EndDate = params.endDate;
      state.ShowClosedAccounts = params.showClosedAccounts ?? false;
      const available = policy.availableViews(
        params.account.getRootAccount().name,
      );
      state.SelectedView =
        params.view && available.includes(params.view)
          ? params.view
          : available[0];
      ensureAggregationInvariant();
      return emit(["sidebar", "header", "viewControls", "viewBody", "details"]);
    },

    /**
     * Applies a full navigation snapshot (e.g. from URL `hashchange` / browser
     * Back-Forward) in one atomic update so listeners render once instead of
     * cascading through separate account/date/view transitions.
     */
    applyNavigation(params: {
      account: Account;
      view?: string;
      startDate: Date;
      endDate: Date;
      showClosedAccounts: boolean;
    }): ReadonlySet<UIRegion> {
      const nextRoot = params.account.getRootAccount();
      const prevRoot = state.AccountListRoot?.getRootAccount();
      const needsSidebarReroot =
        !state.AccountListRoot ||
        prevRoot !== nextRoot ||
        params.account.isParentOf(state.AccountListRoot);

      state.SelectedAccount = params.account;
      if (needsSidebarReroot) {
        state.AccountListRoot = nextRoot;
      }
      state.StartDate = params.startDate;
      state.EndDate = params.endDate;
      state.ShowClosedAccounts = params.showClosedAccounts;
      state.View.ExcludeSubAccounts = [];
      state.Details = null;
      const available = policy.availableViews(nextRoot.name);
      state.SelectedView =
        params.view && available.includes(params.view)
          ? params.view
          : available[0];
      updateAggregationForTimeRange(state);
      ensureAggregationInvariant();
      return emit(["sidebar", "header", "viewControls", "viewBody", "details"]);
    },

    selectRoot(account: Account): ReadonlySet<UIRegion> {
      state.SelectedAccount = account;
      state.AccountListRoot = account;
      state.View.ExcludeSubAccounts = [];
      state.Details = null;
      ensureValidViewForRoot(account.getRootAccount().name);
      return emit(["sidebar", "header", "viewControls", "viewBody", "details"]);
    },

    selectAccount(
      account: Account,
      options?: { rerootSidebar?: boolean },
    ): ReadonlySet<UIRegion> {
      const prevRoot = state.AccountListRoot?.getRootAccount();
      const nextRoot = account.getRootAccount();
      // Re-root the sidebar when explicitly requested (double-click), when
      // climbing above the current list root via breadcrumbs, or when crossing
      // into a different top-level account category.
      const shouldReroot =
        Boolean(options?.rerootSidebar) ||
        !state.AccountListRoot ||
        account.isParentOf(state.AccountListRoot) ||
        prevRoot !== nextRoot;

      state.SelectedAccount = account;
      if (shouldReroot) {
        state.AccountListRoot = account;
      }
      state.View.ExcludeSubAccounts = [];
      state.Details = null;
      ensureValidViewForRoot(nextRoot.name);

      const dirty: UIRegion[] = [
        "header",
        "viewControls",
        "viewBody",
        "details",
      ];
      if (shouldReroot) dirty.unshift("sidebar");
      return emit(dirty);
    },

    selectView(viewId: string): ReadonlySet<UIRegion> {
      const rootName = state.SelectedAccount.getRootAccount().name;
      const available = policy.availableViews(rootName);
      state.SelectedView = available.includes(viewId) ? viewId : available[0];
      state.Details = null;
      ensureAggregationInvariant();
      return emit(["header", "viewControls", "viewBody", "details"]);
    },

    setDateRange(start: Date, end: Date): ReadonlySet<UIRegion> {
      state.StartDate = start;
      state.EndDate = end;
      state.Details = null;
      updateAggregationForTimeRange(state);
      ensureAggregationInvariant();
      // Include "sidebar" because whether an account is closed depends on EndDate.
      return emit(["sidebar", "header", "viewControls", "viewBody", "details"]);
    },

    setShowClosedAccounts(show: boolean): ReadonlySet<UIRegion> {
      state.ShowClosedAccounts = show;
      state.Details = null;
      return emit(["sidebar", "header", "viewBody", "details"]);
    },

    setViewOption(patch: Partial<ViewOptions>): ReadonlySet<UIRegion> {
      const sanitized: Partial<ViewOptions> = { ...patch };
      if (sanitized.BalanceDepth !== undefined) {
        sanitized.BalanceDepth = Math.max(
          1,
          Math.trunc(sanitized.BalanceDepth),
        );
      }
      if (sanitized.AggregatedSubAccountMax !== undefined) {
        sanitized.AggregatedSubAccountMax = Math.max(
          1,
          Math.trunc(sanitized.AggregatedSubAccountMax),
        );
      }
      Object.assign(state.View, sanitized);
      state.Details = null;
      ensureAggregationInvariant();
      return emit(["viewControls", "viewBody", "details"]);
    },

    excludeSubAccount(account: Account): ReadonlySet<UIRegion> {
      if (state.View.ExcludeSubAccounts.includes(account)) {
        return new Set();
      }
      state.View.ExcludeSubAccounts.push(account);
      state.Details = null;
      return emit(["viewControls", "viewBody", "details"]);
    },

    includeSubAccount(account: Account): ReadonlySet<UIRegion> {
      const idx = state.View.ExcludeSubAccounts.indexOf(account);
      if (idx < 0) return new Set();
      state.View.ExcludeSubAccounts.splice(idx, 1);
      state.Details = null;
      return emit(["viewControls", "viewBody", "details"]);
    },

    openDetails(
      group: PostingGroup,
      withSubaccounts = false,
    ): ReadonlySet<UIRegion> {
      state.Details = { group, withSubaccounts };
      return emit(["details"]);
    },

    closeDetails(): ReadonlySet<UIRegion> {
      if (state.Details === null) return new Set();
      state.Details = null;
      return emit(["details"]);
    },

    get actions(): ViewActions {
      return {
        selectAccount: (account, options) => {
          store.selectAccount(account, options);
        },
        setViewOption: (patch) => {
          store.setViewOption(patch);
        },
        excludeSubAccount: (account) => {
          store.excludeSubAccount(account);
        },
        includeSubAccount: (account) => {
          store.includeSubAccount(account);
        },
        openDetails: (group, withSubaccounts) => {
          store.openDetails(group, withSubaccounts);
        },
      };
    },
  };

  return store;
}
