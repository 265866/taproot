import { type KeyboardEvent, type ReactElement, type ReactNode, useId, useRef } from "react";
import { cx } from "../lib/cx";
import type { ControlSize } from "../lib/types";
import { useSideScroll } from "../lib/useSideScroll";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { isGiven, useField } from "./field";

export interface Segment<Value extends string = string> {
  value: Value;
  /** The accessible name, and the text unless `content` or `iconOnly` replaces it. */
  label: string;
  icon?: ReactNode | undefined;
  /** Shows only the icon. The label becomes its tooltip. */
  iconOnly?: boolean | undefined;
  content?: ReactNode | undefined;
  count?: number | string | undefined;
  disabledReason?: string | undefined;
  /** Makes every segment a link, when the choice lives in the URL. Give it to all or none. */
  href?: string | undefined;
}

export interface SegmentedControlProps<Value extends string = string> {
  /** Null while nothing is chosen yet. */
  value: Value | null;
  onChange?: ((value: Value) => void) | undefined;
  options: readonly Segment<Value>[];
  /** Names the group. */
  label: string;
  size?: ControlSize | undefined;
  /** Shares the full width equally. Always so on a phone, unless `overflow` is "scroll". */
  block?: boolean | undefined;
  /** "scroll" keeps one line, for filters with many states. Defaults to "wrap". */
  overflow?: "wrap" | "scroll" | undefined;
  /** Leaves out options whose count is 0, except the chosen one. */
  hideEmpty?: boolean | undefined;
  /**
   * "select" chooses as the arrow keys move. "focus" waits for Space or Enter, for a choice that
   * saves at once. Defaults to "select".
   */
  arrows?: "select" | "focus" | undefined;
  invalid?: boolean | undefined;
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const isZero = (count: number | string | undefined) => count === 0 || count === "0";

/** One choice out of two to six, all visible. A real radio group, or a list of links. */
export function SegmentedControl<Value extends string = string>({
  value,
  onChange,
  options,
  label,
  size = "md",
  block = false,
  overflow = "wrap",
  hideEmpty = false,
  arrows = "select",
  invalid = false,
}: SegmentedControlProps<Value>): ReactElement {
  const text = useText();
  const field = useField()?.control;
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const links = useRef<HTMLUListElement>(null);
  const shown = options.filter(
    (option) => !hideEmpty || option.value === value || !isZero(option.count),
  );
  const isLinks = shown.some((option) => option.href !== undefined);
  const more = useSideScroll(isLinks ? links : group, {
    on: overflow === "scroll",
    order: shown.map((option) => option.value).join(),
    current: value,
    selector: '[aria-current="true"], [aria-checked="true"]',
  });
  const open = shown.filter((option) => !isGiven(option.disabledReason));
  const stop = shown.find((option) => option.value === value) ?? open[0] ?? shown[0];
  /** Only for a segment whose text does not already say it. */
  const nameOf = (option: Segment<Value>) =>
    option.iconOnly || option.content !== undefined
      ? cx(text(option.label), option.count !== undefined && String(option.count))
      : undefined;
  const reasonId = (option: Segment<Value>) => `${id}${options.indexOf(option)}`;
  const reasons = shown.filter((option) => isGiven(option.disabledReason));

  const inside = (option: Segment<Value>) => (
    <>
      {isGiven(option.icon) ? <span className="pg-segment-icon">{option.icon}</span> : null}
      {option.iconOnly ? null : (
        <span className="pg-segment-label">{option.content ?? text(option.label)}</span>
      )}
      {option.count === undefined ? null : (
        <>
          {" "}
          <span className="pg-segment-count">{text(String(option.count))}</span>
        </>
      )}
    </>
  );
  const looks = {
    className: "pg-segments",
    "data-size": size,
    "data-block": block || undefined,
    "data-overflow": overflow,
    "data-more": more,
    "data-invalid": invalid || field?.["aria-invalid"] || undefined,
  };
  const notes =
    reasons.length === 0 ? null : (
      <ul className="pg-segments-reasons">
        {reasons.map((option) => (
          <li className="pg-segments-reason" key={option.value}>
            {text(option.label)}: <span id={reasonId(option)}>{text(option.disabledReason)}</span>
          </li>
        ))}
      </ul>
    );

  if (isLinks) {
    return (
      <div className="pg-segments-group" data-block={block || undefined} data-overflow={overflow}>
        <ul {...looks} ref={links} aria-label={text(label)}>
          {shown.map((option) => (
            <li className="pg-segment-item" key={option.value}>
              {option.href === undefined || isGiven(option.disabledReason) ? (
                <span
                  className="pg-segment"
                  data-blocked=""
                  title={option.iconOnly ? text(option.label) : undefined}
                >
                  {inside(option)}
                </span>
              ) : (
                <Link
                  className="pg-segment"
                  href={option.href}
                  scroll="keep"
                  aria-current={option.value === value ? "true" : undefined}
                  aria-label={nameOf(option)}
                  title={option.iconOnly ? text(option.label) : undefined}
                >
                  {inside(option)}
                </Link>
              )}
            </li>
          ))}
        </ul>
        {notes}
      </div>
    );
  }

  const choose = (option: Segment<Value>) => {
    if (!isGiven(option.disabledReason) && option.value !== value) onChange?.(option.value);
  };

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || open.length === 0) return;
    const buttons = [...(group.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const from = buttons.indexOf(event.target as HTMLElement);
    const step = STEPS[event.key];
    let next = -1;
    if (event.key === "Home") next = shown.indexOf(open[0] as Segment<Value>);
    else if (event.key === "End") next = shown.indexOf(open[open.length - 1] as Segment<Value>);
    else if (step !== undefined) {
      next = from;
      do next = (next + step + shown.length) % shown.length;
      while (isGiven(shown[next]?.disabledReason) && next !== from);
    }
    const option = shown[next];
    if (!option) return;
    event.preventDefault();
    buttons[next]?.focus();
    if (arrows === "select") choose(option);
  };

  return (
    <div className="pg-segments-group" data-block={block || undefined} data-overflow={overflow}>
      <div
        {...looks}
        ref={group}
        role="radiogroup"
        id={field?.id}
        aria-label={text(label)}
        aria-invalid={invalid || field?.["aria-invalid"] || undefined}
        aria-required={field?.["aria-required"]}
        aria-describedby={field?.["aria-describedby"]}
        onKeyDown={keyDown}
      >
        {shown.map((option) => {
          const blocked = isGiven(option.disabledReason);
          return (
            // biome-ignore lint/a11y/useSemanticElements: arrows must be able to move without choosing.
            <button
              type="button"
              role="radio"
              key={option.value}
              className="pg-segment"
              aria-checked={option.value === value}
              aria-disabled={blocked || undefined}
              aria-describedby={blocked ? reasonId(option) : undefined}
              aria-label={nameOf(option)}
              title={option.iconOnly ? text(option.label) : undefined}
              tabIndex={option === stop ? 0 : -1}
              onClick={() => choose(option)}
            >
              {inside(option)}
            </button>
          );
        })}
      </div>
      {notes}
    </div>
  );
}
