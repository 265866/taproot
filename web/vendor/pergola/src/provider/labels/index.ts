import { CONTENT_LABELS } from "./content";
import { CONTROL_LABELS } from "./controls";
import { HOOK_LABELS } from "./hooks";
import { LAYOUT_LABELS } from "./layout";
import { TABLE_LABELS } from "./table";

/** The library's own words, in English. Each group owns one file, and no key appears in two. */
export const DEFAULT_LABELS = {
  ...LAYOUT_LABELS,
  ...CONTENT_LABELS,
  ...TABLE_LABELS,
  ...CONTROL_LABELS,
  ...HOOK_LABELS,
};

export type PergolaLabels = typeof DEFAULT_LABELS;

export type LabelOverrides = { [Key in keyof PergolaLabels]?: PergolaLabels[Key] | undefined };

/** The defaults with some words replaced. An undefined override keeps the default. */
export function mergeLabels(overrides: LabelOverrides | undefined): PergolaLabels {
  if (!overrides) return DEFAULT_LABELS;
  const given = Object.entries(overrides).filter(([, label]) => label !== undefined);
  return { ...DEFAULT_LABELS, ...Object.fromEntries(given) };
}
