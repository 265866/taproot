import type { ReactNode } from "react";

/**
 * What a status means, everywhere in the library. `ok` and `neutral` are quiet. `warning`, `danger`
 * and `info` ask for attention. A meaning of the app's own is a `color`, not a new tone.
 */
export type Tone = "ok" | "warning" | "danger" | "info" | "neutral";

/** 28px and 32px. Both grow to 44px under a finger. */
export type ControlSize = "sm" | "md";

export type HeadingLevel = 1 | 2 | 3 | 4;

/** A moment: milliseconds since 1970, a `Date`, or an ISO string. */
export type Moment = number | Date | string;

/**
 * One thing a person can do, as data. Menus, page headers and toasts all take it. Give either
 * `href` or `onSelect`.
 */
export interface ActionItem {
  /** Unique among the actions beside it. */
  id: string;
  label: string;
  icon?: ReactNode | undefined;
  onSelect?: (() => void) | undefined;
  href?: string | undefined;
  /** Opens in a new tab, without passing the page's address. */
  external?: boolean | undefined;
  /** Downloads instead of navigating. A string names the file. */
  download?: boolean | string | undefined;
  /** Destructive. Drawn in the danger color and kept last. */
  danger?: boolean | undefined;
  /** Running now. It keeps its place and ignores clicks. */
  busy?: boolean | undefined;
  /** Why it cannot be used. It stays focusable, and the reason is written beside it. */
  disabledReason?: string | undefined;
}
