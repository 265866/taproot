import type { PergolaLabels } from "../provider/labels";

/** What an alert says. Data that is still there was loaded, so only its refresh has failed. */
export function failure(what: "load" | "refresh", reason: string, labels: PergolaLabels): string {
  const known = reason.trim() !== "";
  if (what === "load") return known ? labels.loadFailedBecause(reason) : labels.loadFailed;
  return known ? labels.refreshFailedBecause(reason) : labels.refreshFailed;
}
