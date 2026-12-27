import {
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cx } from "../lib/cx";
import { useEarly, useHydrating } from "../lib/hydrating";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { isGiven, useOwnField } from "./field";
import { useBothRefs } from "./refs";

export interface TextFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "prefix" | "onChange" | "value"> {
  ref?: Ref<HTMLInputElement> | undefined;
  value: string;
  /** The text exactly as typed. Nothing is trimmed, recased or formatted. */
  onValueChange: (value: string) => void;
  size?: ControlSize | undefined;
  /** For addresses, keys and codes. Also turns off spelling and capitals. */
  mono?: boolean | undefined;
  /** Inside the field, before the text. */
  prefix?: ReactNode | undefined;
  /** Inside the field, after the text. */
  suffix?: ReactNode | undefined;
  /** Adds Show and Hide to a password. */
  reveal?: boolean | undefined;
  /** Marks it as wrong. A `FormField` with an error does this by itself. */
  invalid?: boolean | undefined;
  /** Suggestions from the browser. For anything richer, use `Combobox`. */
  suggestions?: readonly string[] | undefined;
  /** Why it cannot be edited, written under it. */
  lockedReason?: string | undefined;
}

/** Attributes that stop a phone or a browser from changing a code as it is typed. */
const AS_TYPED = { spellCheck: false, autoCapitalize: "none", autoCorrect: "off" } as const;

/**
 * Keeps the field at the app's text. React would do so by itself with a `value`, but writes that into the
 * page's HTML too, where a style sheet, an extension or a saved page can read a password. Nor may a field
 * begin or stop to have one, as it would when it turns into a password. So the text is set by hand in all.
 */
function useValue(
  input: RefObject<HTMLInputElement | null>,
  value: string,
  /** What the page's HTML holds. */
  drawn: string,
  onValueChange: (value: string) => void,
) {
  const latest = useRef(value);
  const write = () => {
    const { current: node } = input;
    if (node && node.value !== latest.current) node.value = latest.current;
  };
  const hydrating = useHydrating();
  useEarly(() => {
    const { current: node } = input;
    if (!node) return;
    const { value: typed } = node;
    // The text of a server is only an attribute. Set once, it is the field's own, and stays when that goes.
    node.value = typed;
    if (typed !== drawn) onValueChange(typed);
  });
  useLayoutEffect(() => {
    latest.current = value;
    if (!hydrating) write();
  });
  // Text that the app does not take goes again.
  return () => queueMicrotask(write);
}

/** One line of text. Every native attribute passes through, `autoComplete` included. */
export function TextField({
  ref,
  value,
  onValueChange,
  size = "md",
  mono = false,
  prefix,
  suffix,
  reveal = false,
  invalid = false,
  suggestions,
  lockedReason,
  type = "text",
  disabled = false,
  readOnly = false,
  className,
  id: ownId,
  "aria-describedby": describedBy,
  "aria-label": label,
  placeholder,
  ...rest
}: TextFieldProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const field = useOwnField()?.control;
  const listId = useId();
  const reasonId = useId();
  const input = useRef<HTMLInputElement>(null);
  const setInput = useBothRefs(input, ref);
  const [shown, setShown] = useState(false);
  // An app with a Show button of its own changes the type. Its text is a password then too.
  const [wasSecret, setSecret] = useState(type === "password");
  const isSecret = wasSecret || type === "password";
  if (isSecret && !wasSecret) setSecret(true);
  const changed = useValue(input, value, isSecret ? "" : value, onValueChange);
  const locked = isGiven(lockedReason);
  const blocked = disabled || locked;

  /** A press beside the text still means the field. */
  const focusInput = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === input.current) return;
    event.preventDefault();
    if (!(event.target instanceof Element && event.target.closest("button"))) {
      input.current?.focus();
    }
  };

  return (
    <div className={cx("pg-text-field-group", className)}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a press beside the text is a press on the input, which the keyboard reaches by itself. */}
      <div
        className="pg-text-field"
        data-size={size}
        data-mono={mono || undefined}
        data-invalid={invalid || field?.["aria-invalid"] || undefined}
        data-blocked={blocked || undefined}
        onMouseDown={focusInput}
      >
        {isGiven(prefix) ? <span className="pg-text-field-prefix">{text(prefix)}</span> : null}
        <input
          {...(mono || type === "password" ? AS_TYPED : {})}
          {...rest}
          ref={setInput}
          className="pg-text-field-input"
          type={type === "password" && reveal && shown ? "text" : type}
          defaultValue={isSecret ? undefined : value}
          onChange={(event) => {
            onValueChange(event.currentTarget.value);
            changed();
          }}
          readOnly={readOnly || blocked}
          id={field?.id ?? ownId}
          list={suggestions ? listId : rest.list}
          placeholder={text(placeholder)}
          aria-label={text(label)}
          aria-disabled={blocked || undefined}
          aria-invalid={invalid || field?.["aria-invalid"] || rest["aria-invalid"]}
          aria-required={field?.["aria-required"] ?? rest["aria-required"]}
          aria-describedby={
            cx(describedBy, field?.["aria-describedby"], locked && reasonId) || undefined
          }
        />
        {isGiven(suffix) ? <span className="pg-text-field-suffix">{text(suffix)}</span> : null}
        {reveal && type === "password" ? (
          <button
            type="button"
            className="pg-text-field-reveal"
            onClick={() => setShown(!shown)}
            aria-controls={field?.id ?? ownId}
          >
            {shown ? labels.hide : labels.show}
          </button>
        ) : null}
      </div>
      {suggestions ? (
        <datalist className="pg-text-field-list" id={listId}>
          {suggestions.map((suggestion) => (
            <option className="pg-text-field-option" key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
      {locked ? (
        <p className="pg-text-field-reason" id={reasonId}>
          {text(lockedReason)}
        </p>
      ) : null}
    </div>
  );
}
