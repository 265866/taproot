import type { KeyboardEvent, ReactElement, ReactNode, Ref } from "react";
import { useRef } from "react";
import { useEarly } from "../lib/hydrating";
import { IconChevronDown } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { isGiven } from "./field";
import { toGroups } from "./options";
import { useBothRefs } from "./refs";
import type { SelectProps } from "./Select";

export interface NativeSelectProps
  extends Pick<SelectProps, "value" | "options" | "label" | "prefix" | "placeholder" | "width"> {
  /** Called with whatever the browser reports. */
  pick: (value: string) => void;
  /** The text for a value that is not among the options. */
  missingText?: string | undefined;
  disabled?: boolean | undefined;
  /** Attributes for the control itself. */
  control?: object | undefined;
  /** Something else names it, so `label` does not. */
  isNamed?: boolean | undefined;
  box?: Ref<HTMLSpanElement> | undefined;
  children?: ReactNode | undefined;
}

/** The value of the browser's empty option. A disabled option is never sent with a form. */
const NOTHING = "pg:nothing";

/** The browser's own picker, which needs none of what a `Select` opens. */
export function NativeSelect({
  value,
  options,
  label,
  prefix,
  placeholder,
  width = "content",
  pick,
  missingText,
  disabled = false,
  control,
  isNamed = false,
  box,
  children,
}: NativeSelectProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const own = useRef<HTMLSpanElement>(null);
  const both = useBothRefs(own, box);

  useEarly(() => {
    const list = own.current?.querySelector("select");
    const drawn = [...(list?.options ?? [])].find((option) => option.defaultSelected);
    if (list && list.value !== drawn?.value) pick(list.value);
  });

  return (
    <span className="pg-select" data-width={width} data-native="" ref={both}>
      {prefix === undefined ? null : (
        <span className="pg-select-prefix" aria-hidden="true">
          {text(prefix)}
        </span>
      )}
      <select
        {...control}
        className="pg-select-trigger"
        data-placeholder={value === null || undefined}
        aria-label={isNamed ? undefined : text(label)}
        value={value ?? NOTHING}
        onChange={(event) => pick(event.currentTarget.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (disabled && event.key !== "Tab") event.preventDefault();
        }}
        onMouseDown={(event) => {
          if (disabled) event.preventDefault();
        }}
      >
        {value === null ? (
          <option className="pg-select-option" value={NOTHING} disabled hidden>
            {text(placeholder ?? "")}
          </option>
        ) : null}
        {value !== null && missingText !== undefined ? (
          <option className="pg-select-option" value={value} hidden>
            {text(missingText)}
          </option>
        ) : null}
        {toGroups(options).map((group) => {
          const children = group.items.map((option) => (
            <option
              className="pg-select-option"
              key={option.value}
              value={option.value}
              disabled={isGiven(option.disabledReason)}
            >
              {option.disabledReason
                ? labels.blockedOption(text(option.label), text(option.disabledReason))
                : text(option.label)}
            </option>
          ));
          if (group.name === null) return children;
          return (
            <optgroup className="pg-select-group" key={group.name} label={text(group.name)}>
              {children}
            </optgroup>
          );
        })}
      </select>
      <IconChevronDown className="pg-select-arrow" size={14} />
      {children}
    </span>
  );
}
