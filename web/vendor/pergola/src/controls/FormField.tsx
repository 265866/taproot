import { type ReactElement, type ReactNode, useId, useMemo } from "react";
import { cx } from "../lib/cx";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { FieldContext, isGiven, useClaims, useOwnField } from "./field";

/** What a control needs to belong to its field. Spread it on an input of the app's own. */
export interface FieldControlProps {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
  "aria-required": true | undefined;
}

export interface FormFieldProps {
  label: string;
  /** Keeps the label for screen readers only. */
  hideLabel?: boolean | undefined;
  /** One short sentence under the control. */
  hint?: ReactNode | undefined;
  /** Replaces the hint, and marks the control as invalid. */
  error?: ReactNode | undefined;
  /** Keeps the hint above an error, for one that says what is allowed. */
  keepHint?: boolean | undefined;
  /** Like an error, but saving is still allowed. */
  warning?: ReactNode | undefined;
  /** Adds the word "optional" after the label. */
  optional?: boolean | undefined;
  required?: boolean | undefined;
  /** A short state after the label, such as "Default" or "Edited". */
  tag?: ReactNode | undefined;
  /** Something small at the end of the label's line, such as "Use default". */
  action?: ReactNode | undefined;
  /** Keeps a line free for the error, so nothing below moves. Defaults to false. */
  reserveError?: boolean | undefined;
  /** 160, 280 or 440px, or the full width. Defaults to "full". */
  width?: "sm" | "md" | "lg" | "full" | undefined;
  /** An id for a link to this field. */
  anchor?: string | undefined;
  /**
   * The control. Pergola's own controls wire themselves to the field. For anything else, pass a
   * function and spread what it is given.
   */
  children: ReactNode | ((control: FieldControlProps) => ReactNode);
}

/** A label, a control, and the hint or error that belongs to it. */
export function FormField({
  label,
  hideLabel = false,
  hint,
  error,
  keepHint = false,
  warning,
  optional = false,
  required = false,
  tag,
  action,
  reserveError = false,
  width = "full",
  anchor,
  children,
}: FormFieldProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const id = useId();
  const labelId = `${id}label`;
  const optionalId = `${id}optional`;
  const hintId = `${id}hint`;
  const errorId = `${id}error`;
  const warningId = `${id}warning`;
  const hasError = isGiven(error);
  const hasHint = (keepHint || !hasError) && isGiven(hint);
  const hasWarning = !hasError && isGiven(warning);
  const describedBy =
    cx(optional && optionalId, hasHint && hintId, hasWarning && warningId, hasError && errorId) ||
    undefined;

  const isOwn = typeof children === "function";
  const { claim, isClaimed } = useClaims();
  const Label = isClaimed || isOwn ? "label" : "span";
  const field = useMemo(
    () => ({
      control: {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": hasError || undefined,
        "aria-required": required || undefined,
      } satisfies FieldControlProps,
      labelId,
      hasError,
      claim,
    }),
    [id, labelId, describedBy, hasError, required, claim],
  );

  return (
    <div className="pg-field" id={anchor} data-width={width}>
      <div
        className={cx(
          "pg-field-head",
          hideLabel && !isGiven(tag) && !isGiven(action) && "pg-sr-only",
        )}
      >
        <Label
          className={cx("pg-field-label", hideLabel && "pg-sr-only")}
          id={labelId}
          {...(Label === "label" ? { htmlFor: id } : {})}
        >
          {text(label)}
        </Label>
        {required ? (
          <span className="pg-field-required" aria-hidden="true">
            *
          </span>
        ) : null}
        {optional ? (
          <span className="pg-field-optional" id={optionalId}>
            {labels.optional}
          </span>
        ) : null}
        {isGiven(tag) ? <span className="pg-field-tag">{text(tag)}</span> : null}
        {isGiven(action) ? <span className="pg-field-action">{action}</span> : null}
      </div>
      <FieldContext value={field}>{isOwn ? children(field.control) : children}</FieldContext>
      {reserveError || hasHint || hasWarning || hasError ? (
        <div className="pg-field-notes" data-reserve={reserveError || undefined}>
          {hasHint ? (
            <p className="pg-field-hint" id={hintId}>
              {text(hint)}
            </p>
          ) : null}
          {hasWarning ? (
            <p className="pg-field-warning" id={warningId}>
              {text(warning)}
            </p>
          ) : null}
          {hasError ? (
            <p className="pg-field-error" id={errorId}>
              {text(error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The props of the field around a control, or null outside one. */
export function useFieldControl(): FieldControlProps | null {
  return useOwnField()?.control ?? null;
}

export interface FieldGroupProps {
  legend: string;
  hideLegend?: boolean | undefined;
  hint?: ReactNode | undefined;
  error?: ReactNode | undefined;
  /** "row" puts fields side by side where they fit. Defaults to "column". */
  direction?: "column" | "row" | undefined;
  children: ReactNode;
}

/** Fields that answer one question together, in a real `<fieldset>`. */
export function FieldGroup({
  legend,
  hideLegend = false,
  hint,
  error,
  direction = "column",
  children,
}: FieldGroupProps): ReactElement {
  const text = useText();
  const id = useId();
  const hasError = isGiven(error);
  const hasNote = hasError || isGiven(hint);
  return (
    <fieldset
      className="pg-fieldset"
      data-direction={direction}
      aria-describedby={hasNote ? id : undefined}
    >
      <legend className={cx("pg-fieldset-legend", hideLegend && "pg-sr-only")}>
        {text(legend)}
      </legend>
      <div className="pg-fieldset-fields">{children}</div>
      {hasNote ? (
        <p className={hasError ? "pg-field-error" : "pg-field-hint"} id={id}>
          {text(hasError ? error : hint)}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Moves focus to the first invalid control in a form, after a submit was refused. */
export function focusFirstInvalid(form: HTMLElement): boolean {
  for (const invalid of form.querySelectorAll<HTMLElement>('[aria-invalid="true"]')) {
    // A group is invalid as a whole. Its one Tab stop takes the focus.
    const target =
      invalid.tabIndex >= 0 ? invalid : invalid.querySelector<HTMLElement>('[tabindex="0"]');
    target?.focus();
    if (target && document.activeElement === target) return true;
  }
  return false;
}
