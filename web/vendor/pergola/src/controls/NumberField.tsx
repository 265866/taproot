import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useId,
  useRef,
  useState,
} from "react";
import { cx } from "../lib/cx";
import { useHydrating } from "../lib/hydrating";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { isGiven, useField } from "./field";
import { readNumber, stepNumber } from "./number";
import { useBothRefs } from "./refs";
import { TextField } from "./TextField";

export interface NumberFieldProps {
  ref?: Ref<HTMLInputElement> | undefined;
  /**
   * What is in the field, as text. "12e" and "" are allowed, because a person is still typing. While somebody
   * types, a new one shows at once, or with `onCommit` only once they are done.
   */
  value: string;
  /** `number` is null while the text is empty, unreadable or outside the limits. */
  onValueChange: (text: string, number: number | null) => void;
  /** Called on Enter and when the field loses focus, only with a valid number that changed. */
  onCommit?: ((number: number) => void) | undefined;
  /** The saved text. Escape goes back to it. */
  savedValue?: string | undefined;
  min?: number | undefined;
  max?: number | undefined;
  /** Refuses a decimal point. */
  integer?: boolean | undefined;
  /** What the up and down arrows add and take away. Defaults to 1. */
  step?: number | undefined;
  /** After the number, such as "minutes" or "%". */
  unit?: ReactNode | undefined;
  /** Before the number, such as "$". */
  prefix?: ReactNode | undefined;
  /** An easier way to read it, such as "2 h 30 min". */
  reading?: ReactNode | undefined;
  size?: ControlSize | undefined;
  /** The accessible name, outside a `FormField`. */
  label?: string | undefined;
  /** Replaces the built-in message for text it cannot accept. */
  error?: ReactNode | undefined;
  disabled?: boolean | undefined;
  lockedReason?: string | undefined;
  name?: string | undefined;
  placeholder?: string | undefined;
}

/**
 * A number typed as text. It never clamps, rounds or rewrites what was typed, and says what is wrong
 * instead. Use a `TextField` for amounts too large for a JavaScript number.
 */
export function NumberField({
  ref,
  value,
  onValueChange,
  onCommit,
  savedValue,
  min,
  max,
  integer,
  step = 1,
  unit,
  prefix,
  reading,
  size,
  label,
  error,
  disabled,
  lockedReason,
  name,
  placeholder,
}: NumberFieldProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const field = useField();
  const errorId = useId();
  const readingId = useId();
  const hydrating = useHydrating();
  const input = useRef<HTMLInputElement>(null);
  const setInput = useBothRefs(input, ref);
  const read = (typed: string) => readNumber(typed, { min, max, integer });

  // What is being typed. It wins over `value` until it is committed, so a refresh cannot take it.
  const [draft, setDraft] = useState<string | null>(null);
  // An app that commits nothing keeps the text itself. What it says now has the last word.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (!onCommit && draft !== null && draft !== value) setDraft(null);
  }
  // Half a number is not a mistake yet. A message waits until the field is left.
  const [settled, setSettled] = useState(true);
  const shown = draft ?? value;
  const { number, problem } = read(shown);

  const committed = useRef<number | null>(null);
  const base = useRef({ saved: savedValue, number: read(savedValue ?? value).number });
  if (base.current.saved !== savedValue) {
    base.current = { saved: savedValue, number: read(savedValue ?? value).number };
    committed.current = null;
  }

  // What was typed stays as it is until the app lets it be changed again.
  const blocked = disabled || isGiven(lockedReason);
  /** With `again`, also a number that was sent before and is not the saved one, unless it is on its way. */
  const commit = (again: boolean, typed = draft) => {
    if (blocked) return;
    setSettled(true);
    if (typed === null && !again) return;
    const { number } = read(typed ?? value);
    if (onCommit && typed !== null && typed !== value) onValueChange(typed, number);
    setDraft(null);
    if (number === null) return;
    const isUnsaved = again && !field?.isSaving && number !== base.current.number;
    const isNew = typed !== null && number !== (committed.current ?? base.current.number);
    const changed = isNew || isUnsaved;
    if (!changed) return;
    committed.current = number;
    onCommit?.(number);
  };

  const write = (typed: string) => {
    if (problem === null) setSettled(false);
    setDraft(typed);
    onValueChange(typed, read(typed).number);
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || blocked) return;
    if (event.key === "Enter" && !event.repeat) commit(true);
    const isStep = event.key === "ArrowUp" || event.key === "ArrowDown";
    if (isStep && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)) {
      event.preventDefault();
      const next = stepNumber(shown, event.key === "ArrowUp" ? step : -step, { min, max, integer });
      if (next !== null && next !== shown) write(next);
    }
    if (event.key === "Escape" && savedValue !== undefined && shown !== savedValue) {
      // The first Escape is for the number. A dialog around it closes on the next.
      event.preventDefault();
      event.stopPropagation();
      setDraft(null);
      setSettled(true);
      // The try is over, whether it was refused or not. The same number later is another one.
      committed.current = null;
      onValueChange(savedValue, read(savedValue).number);
    }
  };

  const messages = {
    unreadable: labels.numberUnreadable,
    whole: labels.numberWhole,
    range: labels.numberRange(min, max),
    large: labels.numberTooLarge,
  };
  const wrong = settled && problem !== null;
  const showError = wrong && !field?.hasError;
  const showReading = isGiven(reading) && !wrong;

  return (
    <div className="pg-number-field">
      <TextField
        ref={setInput}
        value={shown}
        onValueChange={(typed) => {
          // Typed before the page's script came, and left before that too.
          const isLeft = hydrating && document.activeElement !== input.current;
          if (!isLeft) write(typed);
          else if (onCommit) commit(false, typed);
          else onValueChange(typed, read(typed).number);
        }}
        role="spinbutton"
        aria-valuenow={number ?? undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        onFocus={() => {
          // Until a number is saved, and after a failure, what it was before is still the saved one.
          if (savedValue !== undefined || field?.hasError || field?.isSaving) return;
          base.current = { saved: undefined, number };
          committed.current = null;
        }}
        onBlur={() => commit(field?.hasError ?? false)}
        onKeyDown={keyDown}
        size={size}
        inputMode={min !== undefined && min >= 0 ? (integer ? "numeric" : "decimal") : "text"}
        autoComplete="off"
        name={name}
        placeholder={placeholder}
        prefix={prefix}
        suffix={isGiven(unit) ? <span className="pg-number-field-unit">{text(unit)}</span> : null}
        disabled={disabled}
        lockedReason={lockedReason}
        invalid={wrong}
        aria-label={label}
        aria-describedby={cx(showReading && readingId, showError && errorId) || undefined}
      />
      {showReading ? (
        <p className="pg-number-field-reading" id={readingId}>
          {text(reading)}
        </p>
      ) : null}
      {showError ? (
        <p className="pg-number-field-error" id={errorId}>
          {isGiven(error) ? text(error) : messages[problem]}
        </p>
      ) : null}
    </div>
  );
}
