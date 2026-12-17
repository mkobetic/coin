/**
 * Native `<dialog id="details">` controller displaying the top 20 postings
 * (by absolute converted amount) for a clicked aggregated table cell or chart
 * bar segment.
 */
import { select } from "d3-selection";
import type { AppState } from "./state";
import { topN } from "./utils";
import { preparePostingTableModel, renderPostingTable } from "./viewsRegister";

export const DetailsSelector = "dialog#details";

export function syncDetailsDialog(
  state: Readonly<AppState>,
  onClose: () => void,
) {
  const details = select<HTMLDialogElement, unknown>(DetailsSelector);
  const dialog = details.node();
  if (!dialog) return;

  if (!state.Details) {
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    return;
  }

  dialog.replaceChildren();
  details
    .insert("button")
    .attr("type", "button")
    .attr("class", "details-close")
    .attr("aria-label", "Close details")
    .text("× Close")
    .on("click", onClose);
  // Dismiss on backdrop clicks: native `<dialog>` targets itself for both its
  // padding area and its `::backdrop`, so compare pointer coordinates against
  // the dialog box to avoid closing when clicking inside the padding.
  details.on("click", (e: MouseEvent) => {
    if (e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inDialog =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!inDialog) onClose();
  });
  // Intercept Escape-key dismissal so store `state.Details` stays in sync.
  details.on("cancel", (e: Event) => {
    e.preventDefault();
    onClose();
  });

  const account = state.SelectedAccount;
  const data = topN(state.Details.group.postings, 20, account.commodity);
  const model = preparePostingTableModel(account, data, {
    showSubAccounts: state.Details.withSubaccounts,
    showLocation: true,
  });
  renderPostingTable(dialog, model);

  if (!dialog.open) {
    dialog.showModal();
  }
}
