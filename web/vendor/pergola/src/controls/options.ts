export interface OptionGroup<Option> {
  /** Null for options without a heading. */
  name: string | null;
  items: Option[];
}

/** Gathers options under their headings, in the order each heading first appears. */
export function toGroups<Option extends { group?: string | undefined }>(
  options: readonly Option[],
): OptionGroup<Option>[] {
  const groups: OptionGroup<Option>[] = [];
  for (const option of options) {
    const name = option.group ?? null;
    const last = groups[groups.length - 1];
    // Options without a heading stay where they are. Those with one join it.
    const group =
      name === null
        ? last?.name === null
          ? last
          : undefined
        : groups.find((other) => other.name === name);
    if (group) group.items.push(option);
    else groups.push({ name, items: [option] });
  }
  return groups;
}
