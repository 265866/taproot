import { useLayoutEffect } from "react";

const NAMES = ["pgTop", "pgBar", "pgMenu"] as const;
type Flags = { [Name in (typeof NAMES)[number]]?: number | undefined };

/** What each shell on the page says. An app may have two for a moment, or one inside another's page. */
const said = new Set<Flags>();

/** With several, the widest screen on which one of them counts. For a top bar any will do. */
function tell(): void {
  const { dataset } = document.documentElement;
  for (const name of NAMES) {
    let most = -1;
    for (const { [name]: width = -1 } of said) most = Math.max(most, width);
    const value = most < 0 ? undefined : `${most || ""}`;
    // Said again, it would make the browser look at the page again.
    if (dataset[name] === value) continue;
    if (value === undefined) delete dataset[name];
    else dataset[name] = value;
  }
}

/** For what is outside of the shell, and the window itself. Each number is a width, or 0 for any. */
export function useFlags({ pgTop, pgBar, pgMenu }: Flags): void {
  useLayoutEffect(() => {
    const own = { pgTop, pgBar, pgMenu };
    said.add(own);
    tell();
    return () => {
      said.delete(own);
      tell();
    };
  }, [pgTop, pgBar, pgMenu]);
}
