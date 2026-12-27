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

export interface BadgeSum {
  count: number;
  /** The worst of them. */
  tone: Tone;
  /** What each of them says, when not all of them ask for attention. */
  words: string | undefined;
}

const WORST_FIRST: readonly Tone[] = ["danger", "warning", "info", "ok", "neutral"];
const isUrgent = (tone: Tone) => tone === "danger" || tone === "warning";

/**
 * What a phone's menu button says of the links behind it: every count and alert, and each dot that tells of
 * something wrong. A link that says none of these stands for the links under it. One that does has often added
 * theirs up already.
 */
export function sumBadges(nav: Nav): BadgeSum {
  let count = 0;
  const tones: Tone[] = [];
  const words: string[] = [];
  const links = toGroups(nav).flatMap(({ items }) => items);
  // It grows on the way.
  for (const { badge, items } of links) {
    const tone = badge?.tone ?? (badge?.kind === "alert" ? "danger" : "neutral");
    let own = !badge || (badge.kind === "dot" && !isUrgent(tone)) ? 0 : 1;
    if (badge?.kind === "count") own = Number.parseInt(String(badge.count), 10) || 0;
    if (!badge || own === 0) {
      if (items) links.push(...items);
      continue;
    }
    count += own;
    tones.push(tone);
    words.push(badge.label);
  }
  return {
    count,
    tone: WORST_FIRST.find((tone) => tones.includes(tone)) ?? "neutral",
    words: tones.every(isUrgent) ? undefined : words.join(", "),
  };
}
