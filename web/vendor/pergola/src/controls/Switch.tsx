import { type KeyboardEvent, type ReactElement, type ReactNode, useId } from "react";
import { Spinner } from "../content/Spinner";
import { cx } from "../lib/cx";
import type { ControlSize } from "../lib/types";
import { useText } from "../provider/text";
import { isGiven, useOwnField } from "./field";

export interface SwitchProps {
  checked: boolean;
  /** Asks for the change. The switch moves only when `checked` does. */
  onChange: (checked: boolean) => void;
  label: string;
  hideLabel?: boolean | undefined;
  /** Which side of the switch the label is on. Defaults to "end". */
  labelSide?: "start" | "end" | undefined;
  description?: ReactNode | undefined;
  /** 28 by 16 and 40 by 22. Defaults to "md". */
  size?: ControlSize | undefined;
  /** The change is being saved. It ignores clicks and keeps focus. */
  busy?: boolean | undefined;
  /** Why the last change failed. */
  error?: ReactNode | undefined;
  /** Cannot be changed. It still reads as on or off, and the reason is written under it. */
  lockedReason?: string | undefined;
  /** What on and off mean, written beside it, such as "Paused" and "Running". */
  stateText?: { on: string; off: string } | undefined;
}

/** Turns one thing on or off at once. Space and Enter both work. */
export function Switch({
  checked,
  onChange,
  label,
  hideLabel = false,
  labelSide = "end",
  description,
  size = "md",
  busy = false,
  error,
  lockedReason,
  stateText,
}: SwitchProps): ReactElement {
  const text = useText();
  const field = useOwnField()?.control;
  const ownId = useId();
  const id = field?.id ?? ownId;
  const stateId = `${ownId}state`;
  const descriptionId = `${ownId}description`;
  const reasonId = `${ownId}reason`;
  const errorId = `${ownId}error`;
  const locked = isGiven(lockedReason);
  const described = isGiven(description);
  const failed = isGiven(error);
  const blocked = busy || locked;

  return (
    <div
      className="pg-switch"
      data-size={size}
      data-label-side={labelSide}
      data-bare={hideLabel || undefined}
    >
      <span className="pg-switch-row">
        <button
          type="button"
          role="switch"
          id={id}
          className="pg-switch-track"
          aria-checked={checked}
          aria-label={text(label)}
          aria-disabled={blocked || undefined}
          aria-busy={busy || undefined}
          aria-describedby={
            cx(
              field?.["aria-describedby"],
              stateText && stateId,
              described && descriptionId,
              locked && reasonId,
              failed && errorId,
            ) || undefined
          }
          onClick={() => {
            if (!blocked) onChange(!checked);
          }}
          onKeyDown={(event: KeyboardEvent) => {
            // A held Enter key would turn it on and off again and again.
            if (event.key === "Enter" && event.repeat) event.preventDefault();
          }}
        >
          <span className="pg-switch-thumb">{busy ? <Spinner size={10} /> : null}</span>
        </button>
        {hideLabel ? null : (
          <label className="pg-switch-label" htmlFor={id}>
            {text(label)}
          </label>
        )}
        {stateText ? (
          <span className="pg-switch-state" id={stateId}>
            {text(checked ? stateText.on : stateText.off)}
          </span>
        ) : null}
      </span>
      {described ? (
        <span className="pg-switch-description" id={descriptionId}>
          {text(description)}
        </span>
      ) : null}
      {locked ? (
        <span className="pg-switch-description" id={reasonId}>
          {text(lockedReason)}
        </span>
      ) : null}
      {failed ? (
        <span className="pg-switch-error" id={errorId} role="alert">
          {text(error)}
        </span>
      ) : null}
    </div>
  );
}
