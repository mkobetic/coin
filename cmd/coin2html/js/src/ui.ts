import { select } from "d3-selection";
import {
  type Account,
  Accounts,
  loadJournal,
  MaxDate,
  MinDate,
  Roots,
} from "./account";
import { initTheme } from "./theme";
import { dateToString, decodeImportedData, parseDate } from "./utils";
import {
  EndDateInput,
  RootAccountSelect,
  ShowClosedAccounts,
  StartDateInput,
  State,
  updateAccounts,
  updateAggregationForTimeRange,
  updateView,
  Views,
} from "./views";

async function getImportedData(id: string): Promise<string> {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing imported data element #${id}`);
  return decodeImportedData(el.textContent ?? "", el.dataset.encoding);
}

async function initializeUI() {
  initTheme(() => {
    if (State.SelectedAccount) updateView();
  });

  // Need to load before initializing the UI state.
  loadJournal(await getImportedData("importedJournal"));
  State.SelectedAccount = Accounts.Assets ?? Roots[0];
  State.SelectedView = Object.keys(Views.Assets)[0];
  State.StartDate = MinDate;
  State.EndDate = MaxDate;
  State.ShowClosedAccounts = false;

  const minDate = dateToString(new Date(MinDate.getFullYear(), 0, 1));
  const maxDate = dateToString(new Date(MaxDate.getFullYear() + 1, 0, 1));
  select(EndDateInput)
    .property("value", dateToString(State.EndDate))
    .property("min", minDate)
    .property("max", maxDate)
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      State.EndDate = parseDate(input.value);
      updateAggregationForTimeRange();
      updateView();
    });
  select(StartDateInput)
    .property("value", dateToString(State.StartDate))
    .property("min", minDate)
    .property("max", maxDate)
    .on("change", (e) => {
      const input = e.currentTarget as HTMLInputElement;
      State.StartDate = parseDate(input.value);
      updateAggregationForTimeRange();
      updateView();
    });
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

initializeUI();
