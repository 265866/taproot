import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../controls/Button";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface FilterBarProps {
  /** Names the group of filters. */
  label: string;
  /** A `SearchField`. It gets the most room, and its own line on a phone. */
  search?: ReactNode | undefined;
  /** Selects, segmented controls and switches. They wrap, and pair up on a phone. */
  children?: ReactNode | undefined;
  /** What the filters leave: "12 of 48 keys". Announced when it changes. */
  result?: string | undefined;
  /** How many filters are on. Above 0 it shows "Clear filters". */
  active?: number | undefined;
  onClear?: (() => void) | undefined;
  /** The page's main button, such as "New key". It comes first on a phone. */
  action?: ReactNode | undefined;
  /** "flush" sits inside a section's frame, above its table. Defaults to "plain". */
  look?: "plain" | "flush" | undefined;
}

/** How long the result stays the same before a screen reader hears it, so typing is not read out. */
const SETTLE = 700;

function useSettled(value: string | undefined): string | undefined {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** A search box and filters above a table or a list. */
export function FilterBar({
  label,
  search,
  children,
  result,
  active = 0,
  onClear,
  action,
  look = "plain",
}: FilterBarProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const bar = useRef<HTMLElement>(null);
  const announced = useSettled(result);
  const clear = () => {
    // The button goes away with the last filter. A text field would open a phone's keyboard.
    bar.current?.focus({ preventScroll: true });
    onClear?.();
  };
  return (
    <search
      ref={bar}
      aria-label={text(label)}
      className="pg-filters"
      data-look={look}
      tabIndex={-1}
    >
      <div className="pg-filters-line">
        {search ? <div className="pg-filters-search">{search}</div> : null}
        {children ? <div className="pg-filters-controls">{children}</div> : null}
        {result === undefined && !(active > 0 && onClear) ? null : (
          <div
            className="pg-filters-result"
            // Empty, it only waits for words, because a screen reader misses a region that comes with them.
            data-empty={(result === "" && !(active > 0 && onClear)) || undefined}
          >
            {result === undefined ? null : (
              <>
                <span aria-hidden="true">{text(result)}</span>
                <span className="pg-sr-only" role="status">
                  {text(announced)}
                </span>
              </>
            )}
            {active > 0 && onClear ? (
              <Button size="sm" variant="ghost" className="pg-filters-clear" onClick={clear}>
                {labels.clearFilters}
                <span className="pg-filters-count">{active}</span>
              </Button>
            ) : null}
          </div>
        )}
        {action ? <div className="pg-filters-action">{action}</div> : null}
      </div>
    </search>
  );
}
