/**
 * `aria-modal` tells a screen reader that all outside the dialog is out of reach. A list opened from
 * the dialog and a toast above it are drawn outside it and are not, so while there is one, the page
 * behind is only hidden with `aria-hidden`, as it always is.
 */
const dialogs = new Set<Element>();
let above = 0;

const mark = () => {
  for (const dialog of dialogs) {
    if (above > 0) dialog.removeAttribute("aria-modal");
    else dialog.setAttribute("aria-modal", "true");
  }
};

/** Says that a dialog is modal, until the returned function is called. */
export function markModal(dialog: Element): () => void {
  dialogs.add(dialog);
  mark();
  return () => {
    dialogs.delete(dialog);
    dialog.removeAttribute("aria-modal");
  };
}

/** Something outside every dialog can be reached, until the returned function is called. */
export function reachOverDialogs(): () => void {
  above += 1;
  mark();
  return () => {
    above -= 1;
    mark();
  };
}
