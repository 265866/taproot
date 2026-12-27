import { type ReactElement, type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { Spinner } from "../content/Spinner";
import { cx } from "../lib/cx";
import { IconCheck } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { Button } from "./Button";
import type { FieldControlProps } from "./FormField";
import { FieldContext, isGiven, useClaims } from "./field";

export interface SettingRowProps {
  label: string;
  description?: ReactNode | undefined;
  /** A short state after the label, such as "Default" or "Overridden". */
  tag?: ReactNode | undefined;
  /** "saved" shows for 2.5 seconds after it is set. */
  state?: "idle" | "saving" | "saved" | undefined;
  error?: ReactNode | undefined;
  /** Goes back to the default. Shows a small button. */
  onReset?: (() => void) | undefined;
  /**
   * The width of a field in it: 160, 280 or 440px, and never more than 55% of the row. Defaults to 220px. On a
   * phone a field is as wide as the row.
   */
  controlWidth?: "sm" | "md" | "lg" | undefined;
  /** An id for a link to this setting. */
  anchor?: string | undefined;
  /** The control, or a plain value for a fact that cannot change. It is wired to the label. */
  children: ReactNode;
}

const SAVED_FOR = 2500;

/** One setting on a line: words at the start, control at the end. It stacks on a phone. */
export function SettingRow({
  label,
  description,
  tag,
  state = "idle",
  error,
  onReset,
  controlWidth,
  anchor,
  children,
}: SettingRowProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const id = useId();
  const labelId = `${id}label`;
  const descriptionId = `${id}description`;
  const errorId = `${id}error`;
  const described = isGiven(description);
  const failed = isGiven(error);
  const describedBy = cx(described && descriptionId, failed && errorId) || undefined;
  const isFact = typeof children === "string" || typeof children === "number";

  // "Saved" is news. It leaves after a moment, even if the app keeps the state as it is.
  const [recent, setRecent] = useState(state === "saved");
  const [last, setLast] = useState(state);
  if (last !== state) {
    setLast(state);
    setRecent(state === "saved");
  }
  useEffect(() => {
    if (!recent) return;
    const timer = setTimeout(() => setRecent(false), SAVED_FOR);
    return () => clearTimeout(timer);
  }, [recent]);

  const { claim, isClaimed } = useClaims();
  const Label = isClaimed && !isFact ? "label" : "span";
  const isSaving = state === "saving";
  const field = useMemo(
    () => ({
      control: {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": failed || undefined,
        "aria-required": undefined,
      } satisfies FieldControlProps,
      labelId,
      hasError: failed,
      isSaving,
      claim,
    }),
    [id, labelId, describedBy, failed, isSaving, claim],
  );

  return (
    <div className="pg-setting" id={anchor}>
      <div className="pg-setting-words">
        <div className="pg-setting-head">
          <Label
            className="pg-setting-label"
            id={labelId}
            {...(Label === "label" ? { htmlFor: id } : {})}
          >
            {text(label)}
          </Label>
          {isGiven(tag) ? <span className="pg-setting-tag">{text(tag)}</span> : null}
          <span className="pg-setting-state" role="status" data-state={state}>
            {isSaving ? (
              <>
                <Spinner size={11} /> {labels.saving}
              </>
            ) : null}
            {state === "saved" && recent ? (
              <>
                <IconCheck size={12} /> {labels.saved}
              </>
            ) : null}
          </span>
        </div>
        {described ? (
          <p className="pg-setting-description" id={descriptionId}>
            {text(description)}
          </p>
        ) : null}
        {failed ? (
          <p className="pg-setting-error" id={errorId} role="alert">
            {text(error)}
          </p>
        ) : null}
        {onReset ? (
          <span className="pg-setting-reset">
            <Button
              variant="link"
              disabled={isSaving}
              aria-label={labels.actionOn(labels.useDefault, text(label))}
              onClick={onReset}
            >
              {labels.useDefault}
            </Button>
          </span>
        ) : null}
      </div>
      <div className="pg-setting-control" data-fact={isFact || undefined} data-width={controlWidth}>
        <FieldContext value={field}>{isFact ? text(children) : children}</FieldContext>
      </div>
    </div>
  );
}
