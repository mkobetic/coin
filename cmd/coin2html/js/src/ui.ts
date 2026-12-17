import { select } from "d3-selection";
import {
  type Account,
  Accounts,
  loadJournal,
  MaxDate,
  MinDate,
  Roots,
} from "./account";
import {
  buildDateRangePresets,
  CUSTOM_PRESET_ID,
  canStepDateRange,
  formatRangeTooltip,
  matchDateRangePreset,
  stepDateRange,
} from "./dateRange";
import { initTheme } from "./theme";
import { dateToString, decodeImportedData, parseDate } from "./utils";
import {
  DateNextButton,
  DatePrevButton,
  DateRangeSelect,
  EndDateInput,
  MainView,
  RootAccountSelect,
  ShowClosedAccounts,
  StartDateInput,
  State,
  updateAccounts,
  updateAggregationForTimeRange,
  updateView,
  viewsForRoot,
} from "./views";

export async function getImportedData(id: string): Promise<string> {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing imported data element #${id}`);
  return decodeImportedData(el.textContent ?? "", el.dataset.encoding);
}

function showStartupError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const target =
    document.querySelector(MainView) ??
    document.body ??
    document.documentElement;
  if (!target) return;
  const banner = document.createElement("div");
  banner.className = "error-banner";
  banner.setAttribute("role", "alert");
  banner.textContent = `Failed to load journal: ${message}`;
  target.replaceChildren(banner);
}

export async function initializeUI() {
  initTheme(() => {
    if (State.SelectedAccount) updateView();
  });

  // Need to load before initializing the UI state.
  loadJournal(await getImportedData("importedJournal"));
  const initialAccount = Accounts.Assets ?? Roots[0];
  if (!initialAccount) {
    throw new Error("Journal contains no accounts");
  }
  State.SelectedAccount = initialAccount;
  State.SelectedView = Object.keys(
    viewsForRoot(initialAccount.getRootAccount().name),
  )[0];
  State.StartDate = MinDate;
  State.EndDate = MaxDate;
  State.ShowClosedAccounts = false;

  const minDate = dateToString(new Date(MinDate.getFullYear(), 0, 1));
  const maxDate = dateToString(new Date(MaxDate.getFullYear() + 1, 0, 1));
  const presets = buildDateRangePresets(MinDate, MaxDate);

  const syncDateControls = () => {
    const startStr = dateToString(State.StartDate);
    const endStr = dateToString(State.EndDate);
    select(StartDateInput).property("value", startStr);
    select(EndDateInput).property("value", endStr);
    const matched = matchDateRangePreset(
      State.StartDate,
      State.EndDate,
      presets,
    );
    select(DateRangeSelect).property("value", matched);
    select(DatePrevButton)
      .property(
        "disabled",
        !canStepDateRange(State.StartDate, State.EndDate, MinDate, MaxDate, -1),
      )
      .attr(
        "title",
        formatRangeTooltip(
          -1,
          State.StartDate,
          State.EndDate,
          MinDate,
          MaxDate,
        ),
      );
    select(DateNextButton)
      .property(
        "disabled",
        !canStepDateRange(State.StartDate, State.EndDate, MinDate, MaxDate, 1),
      )
      .attr(
        "title",
        formatRangeTooltip(1, State.StartDate, State.EndDate, MinDate, MaxDate),
      );
  };

  const applyDateRange = (start: Date, end: Date) => {
    State.StartDate = start;
    State.EndDate = end;
    syncDateControls();
    updateAggregationForTimeRange();
    updateView();
  };

  select(DateRangeSelect)
    .on("change", (e) => {
      const sel = e.currentTarget as HTMLSelectElement;
      const preset = presets.find((p) => p.id === sel.value);
      if (preset?.range) {
        applyDateRange(
          new Date(preset.range.start),
          new Date(preset.range.end),
        );
      }
    })
    .selectAll("option")
    .data(presets)
    .join("option")
    .attr("value", (d) => d.id)
    .property("disabled", (d) => d.id === CUSTOM_PRESET_ID)
    .text((d) => d.label);

  select(DatePrevButton).on("click", () => {
    const next = stepDateRange(
      State.StartDate,
      State.EndDate,
      MinDate,
      MaxDate,
      -1,
    );
    applyDateRange(next.start, next.end);
  });

  select(DateNextButton).on("click", () => {
    const next = stepDateRange(
      State.StartDate,
      State.EndDate,
      MinDate,
      MaxDate,
      1,
    );
    applyDateRange(next.start, next.end);
  });

  select(EndDateInput)
    .property("min", minDate)
    .property("max", maxDate)
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const end = input.value ? parseDate(input.value) : new Date(MaxDate);
      const start = end < State.StartDate ? new Date(end) : State.StartDate;
      applyDateRange(start, end);
    });
  select(StartDateInput)
    .property("min", minDate)
    .property("max", maxDate)
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const start = input.value ? parseDate(input.value) : new Date(MinDate);
      const end = start > State.EndDate ? new Date(start) : State.EndDate;
      applyDateRange(start, end);
    });

  syncDateControls();
  type optionWithAccount = HTMLOptionElement & { __data__: Account };
  select(RootAccountSelect)
    .on("change", (e: Event) => {
      const select = e.currentTarget as HTMLSelectElement;
      const account = (
        select.options[select.selectedIndex] as optionWithAccount
      ).__data__;
      State.SelectedAccount = account;
      updateAccounts();
    })
    .selectAll("option")
    .data(Roots)
    .join("option")
    .property("selected", (d) => d == State.SelectedAccount)
    .text((d) => d.fullName);
  select(ShowClosedAccounts)
    .on("change", (e: Event) => {
      const input = e.currentTarget as HTMLInputElement;
      State.ShowClosedAccounts = input.checked;
      updateAccounts();
    })
    .property("checked", State.ShowClosedAccounts);

  // trigger account selection
  updateAccounts();
}

if (
  typeof document !== "undefined" &&
  document.getElementById("importedJournal")
) {
  initializeUI().catch((err) => {
    console.error("Failed to initialize viewer:", err);
    showStartupError(err);
  });
}
