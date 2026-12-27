/** Words used by group E: times, copying and leaving. */
export const HOOK_LABELS = {
  never: "never",
  updated: "updated",
  notLoaded: "Not loaded",
  updateFailed: "refresh failed",
  expired: "Expired",
  noAnswer: (seconds: number) => `No answer after ${seconds} s`,
  leaveTitle: "Leave without saving?",
  /** Gets what each form would lose, or nothing when one of them does not say. */
  leaveBody: (what: readonly string[]) => {
    if (what.length === 0) return "You will lose what you changed on this page.";
    const last = what.slice(-1).join();
    return `You will lose ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ` : ""}${last}.`;
  },
  leaveConfirm: "Leave",
  leaveCancel: "Stay",
};
