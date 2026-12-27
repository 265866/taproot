/** The opening tag of every field and button in the markup that still takes input. */
export function openControls(markup: string): string[] {
  const open: string[] = [];
  const groups: boolean[] = [];
  for (const [tag, closing, name] of markup.matchAll(
    /<(\/?)(fieldset|input|textarea|button)\b[^>]*>/g
  )) {
    if (name === 'fieldset') {
      if (closing) groups.pop();
      else groups.push(tag.includes(' disabled=""'));
      continue;
    }
    if (closing || groups.includes(true)) continue;
    // Opening a folded group changes no setting, so it always works.
    if (tag.includes('pg-collapsible-toggle')) continue;
    if (!/ (aria-disabled="true"|disabled="")/.test(tag)) open.push(tag);
  }
  return open;
}
