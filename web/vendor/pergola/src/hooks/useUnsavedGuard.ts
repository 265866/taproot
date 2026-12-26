import { useEffect } from "react";
import { confirm } from "../controls/ConfirmDialog";
import { useLabels } from "../provider/context";
import type { PergolaLabels } from "../provider/labels";

export interface UnsavedGuardOptions {
  /** What would be lost, for the dialog: "the new schedule". */
  what?: string | undefined;
  /**
   * "leave" asks before a page change and before the tab closes. "close" asks only before the tab
   * closes, for drafts that survive moving between pages. Defaults to "leave".
   */
  when?: "leave" | "close" | undefined;
}

interface Guard {
  what: string | undefined;
  when: "leave" | "close";
  /** The dialog opens outside React, where there is no provider to ask. */
  labels: PergolaLabels;
}

/** A move that has not started by then is not the one that was let through. */
const PASS_LASTS = 2000;

const guards = new Set<Guard>();
/** The next `confirmLeave()` passes. */
let nextPasses = false;
/** The move that was let through may load a new page, and the browser must not ask again. */
let closePasses = false;
let passTimer: ReturnType<typeof setTimeout> | undefined;

function askBeforeClose(event: BeforeUnloadEvent): void {
  if (closePasses) return;
  event.preventDefault();
  // Browsers from before 2023 only ask when this is set.
  event.returnValue = true;
}

function add(guard: Guard): () => void {
  if (guards.size === 0) window.addEventListener("beforeunload", askBeforeClose);
  guards.add(guard);
  return () => {
    guards.delete(guard);
    if (guards.size === 0) window.removeEventListener("beforeunload", askBeforeClose);
  };
}

function letThrough(next: boolean): void {
  nextPasses = next;
  closePasses = true;
  clearTimeout(passTimer);
  passTimer = setTimeout(() => {
    nextPasses = false;
    closePasses = false;
  }, PASS_LASTS);
}

/**
 * Registers work that is not saved yet, while `dirty` is true. Several forms may register at once,
 * and one dialog asks for all of them.
 */
export function useUnsavedGuard(dirty: boolean, options?: UnsavedGuardOptions): void {
  const { what, when = "leave" } = options ?? {};
  const labels = useLabels();
  useEffect(() => (dirty ? add({ what, when, labels }) : undefined), [dirty, what, when, labels]);
}

/**
 * Whether anything would be lost by leaving the page. With "close", whether anything would be lost
 * by closing or reloading the tab, which also loses drafts that survive moving between pages.
 */
export function hasUnsaved(when: "leave" | "close" = "leave"): boolean {
  return [...guards].some((guard) => when === "close" || guard.when === "leave");
}

/**
 * Asks before leaving, if anything is unsaved. The app's router awaits this before every move,
 * including Back. Resolves to true when it may go. Needs a `ConfirmHost`.
 */
export async function confirmLeave(): Promise<boolean> {
  if (nextPasses) {
    nextPasses = false;
    return true;
  }
  const lost = [...guards].filter((guard) => guard.when === "leave");
  const labels = lost[lost.length - 1]?.labels;
  if (!labels) return true;
  const named = lost.flatMap(({ what }) => what ?? []);
  const leaving = await confirm({
    title: labels.leaveTitle,
    // One form without a name could be anything, so then the dialog speaks of the whole page.
    body: labels.leaveBody(named.length === lost.length ? [...new Set(named)] : []),
    action: labels.leaveConfirm,
    cancel: labels.leaveCancel,
    tone: "danger",
  });
  if (leaving) letThrough(false);
  return leaving;
}

/**
 * Lets the next move pass without asking. Call it after a save, just before navigating. It lasts two
 * seconds, so a move that never happens does not let a later one lose work.
 */
export function allowLeave(): void {
  letThrough(true);
}
