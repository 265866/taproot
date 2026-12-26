import type { ReactNode } from "react";
import type { Tone } from "../lib/types";

/** What a navigation badge says. A screen reader hears the label right after the link's name. */
export type NavBadgeValue =
  /** A number. Hidden at 0. A string such as "100+" is shown as it is. */
  | { kind: "count"; count: number | string; label: string; tone?: Tone | undefined }
  /** An exclamation mark, for something wrong without a number. */
  | { kind: "alert"; label: string; tone?: Tone | undefined }
  /** A health dot, always shown, with optional text such as "6/7". */
  | { kind: "dot"; tone: Tone; label: string; text?: string | undefined };

export interface NavItem {
  label: string;
  /** Used in the phone bar, where a long word does not fit. */
  shortLabel?: string | undefined;
  href: string;
  icon?: ReactNode | undefined;
  badge?: NavBadgeValue | undefined;
  /** Other addresses this item stands for, such as "/items" for a list whose pages live there. */
  matches?: readonly string[] | undefined;
  /** Settles whether it is the current one, instead of comparing addresses. */
  current?: boolean | undefined;
  /** Opens in a new tab. */
  external?: boolean | undefined;
  /** One level of pages under it, shown while it or one of them is current. */
  items?: readonly NavItem[] | undefined;
}

export interface NavGroup {
  title?: string | undefined;
  items: readonly NavItem[];
}

/** Links, or titled groups of links, or both. */
export type Nav = readonly (NavItem | NavGroup)[];

export function toGroups(nav: Nav): NavGroup[] {
  const groups: NavGroup[] = [];
  let loose: NavItem[] | null = null;
  for (const entry of nav) {
    if ("href" in entry) {
      if (loose === null) {
        loose = [];
        groups.push({ items: loose });
      }
      loose.push(entry);
    } else {
      loose = null;
      groups.push(entry);
    }
  }
  return groups;
}

/** Whether `path` is `address` or a page below it. The root matches only itself. */
export function isUnder(address: string, path: string): boolean {
  if (path === address) return true;
  if (/^[/#]*$/.test(address) || !path.startsWith(address)) return false;
  return address.endsWith("/") || /[/?#&]/.test(path.charAt(address.length));
}

/** The one current item: the one that says so, or else the one with the longest matching address. */
export function findCurrent(nav: Nav, path: string): NavItem | null {
  const items = toGroups(nav).flatMap((group) =>
    group.items.flatMap((item) => [item, ...(item.items ?? [])]),
  );
  const chosen = items.find((item) => item.current);
  if (chosen) return chosen;
  let best: NavItem | null = null;
  let length = -1;
  for (const item of items) {
    if (item.current === false || item.external) continue;
    for (const address of [item.href, ...(item.matches ?? [])]) {
      if (address.length > length && isUnder(address, path)) {
        best = item;
        length = address.length;
      }
    }
  }
  return best;
}

/** How many things the badges say need attention. A phone's menu button shows it. */
export function countAttention(nav: Nav): number {
  let total = 0;
  for (const group of toGroups(nav)) {
    for (const { badge } of group.items) {
      if (!badge) continue;
      const urgent = badge.tone === undefined ? badge.kind === "alert" : badge.tone === "danger";
      if (!urgent) continue;
      total += badge.kind === "count" ? Number.parseInt(String(badge.count), 10) || 0 : 1;
    }
  }
  return total;
}
