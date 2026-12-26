import {
  type AriaAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TOUCH_QUERY, useMediaQuery } from "../hooks/useMediaQuery";
import { cx } from "../lib/cx";
import { useEarly } from "../lib/hydrating";
import { IconCheck, IconChevronDown } from "../lib/icons";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { FieldContext, isGiven, useOwnField } from "./field";
import { type OptionGroup, toGroups } from "./options";
import {
  type Held,
  type OpenedBy,
  Portal,
  useFirstFocus,
  useFocusBack,
  useItems,
  useListLayer,
  usePlace,
  usePress,
  useRelease,
  useTypeahead,
} from "./popup";

export interface SelectOption<Value extends string = string> {
  value: Value;
  /** Plain text, for the phone's own picker and for typing ahead. */
  label: string;
  /** Richer content for the popup. */
  content?: ReactNode | undefined;
  /** A heading it sits under. */
  group?: string | undefined;
  /** Blocks it, and is written after its label. */
  disabledReason?: string | undefined;
}

export interface SelectProps<Value extends string = string> {
  value: Value | null;
  onChange: (value: Value) => void;
  options: readonly SelectOption<Value>[];
  /** The accessible name, outside a `FormField`. */
  label?: string | undefined;
  /** Written before the chosen label, such as "Sort:". */
  prefix?: string | undefined;
  /** Shown while `value` is null. */
  placeholder?: string | undefined;
  /**
   * The text for a value that is not among the options, such as a deleted item in a saved filter.
   * Defaults to the "notInList" label. The raw value never shows by itself.
   */
  missingLabel?: ((value: Value) => string) | undefined;
  size?: ControlSize | undefined;
  /** "content" is as wide as the longest option. Defaults to "full" in a field, else "content". */
  width?: "full" | "content" | undefined;
  /**
   * When to use the browser's own picker. "touch" does so on phones and tablets, where it is
   * easier. Defaults to "touch".
   */
  native?: "touch" | "always" | "never" | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  name?: string | undefined;
}

/** The value of the browser's empty option. A disabled option is never sent with a form. */
const NOTHING = "pg:nothing";

/** One choice from a list that fits in the head. For a long list, use `Combobox`. */
export function Select<Value extends string = string>({
  value,
  onChange,
  options,
  label,
  prefix,
  placeholder,
  missingLabel,
  size = "md",
  width,
  native = "touch",
  invalid = false,
  disabled = false,
  name,
}: SelectProps<Value>): ReactElement {
  const labels = useLabels();
  const text = useText();
  const field = useOwnField();
  const touch = useMediaQuery(TOUCH_QUERY, true);
  const [open, setOpen] = useState(false);
  const [by, setBy] = useState<OpenedBy>("pointer");
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const typeahead = useTypeahead();
  const { press, held } = usePress(open, (next, how) => {
    setBy(how);
    setOpen(next);
  });
  const box = useRef<HTMLSpanElement>(null);
  const hadFocus = useRef(false);

  const isNative = native === "always" || (native === "touch" && touch);
  const [drawn, setDrawn] = useState(isNative);
  if (drawn !== isNative) {
    hadFocus.current = box.current?.contains(document.activeElement) ?? false;
    setDrawn(isNative);
    setOpen(false);
  }
  if (open && disabled) setOpen(false);
  // A mouse plugged into a tablet changes the element. Whoever was in it stays in it.
  useLayoutEffect(() => {
    if (!hadFocus.current) return;
    hadFocus.current = false;
    const control = box.current?.querySelector<HTMLElement>(drawn ? "select" : "button");
    control?.focus({ preventScroll: true });
  }, [drawn]);

  const chosen = options.find((option) => option.value === value);
  const missing = value !== null && !chosen;
  const missingText = missing ? (missingLabel?.(value) ?? labels.notInList) : "";
  const shown = chosen?.label ?? (missing ? missingText : (placeholder ?? ""));
  const groups = toGroups(options);
  const wide = width ?? (field ? "full" : "content");
  const isInvalid = invalid || field?.control["aria-invalid"] || undefined;
  const pick = (next: string | null) => {
    const option = options.find((one) => one.value === next);
    if (!option || disabled || isGiven(option.disabledReason) || option.value === value) return;
    onChange(option.value);
  };

  useEarly(() => {
    const list = box.current?.querySelector("select");
    const drawn = [...(list?.options ?? [])].find((option) => option.defaultSelected);
    if (list && list.value !== drawn?.value) pick(list.value);
  });

  const common = {
    id: field?.control.id,
    "data-size": size,
    "data-placeholder": value === null || undefined,
    "aria-describedby": field?.control["aria-describedby"],
    "aria-invalid": isInvalid,
    "aria-required": field?.control["aria-required"],
    "aria-disabled": disabled || undefined,
  };
  const lead =
    prefix === undefined ? null : <span className="pg-select-prefix">{text(prefix)} </span>;

  // The same for both ways it is drawn: a form sends the choice, also one that is blocked by now.
  const sent =
    name !== undefined && value !== null ? (
      <input type="hidden" className="pg-select-sent" name={name} value={value} />
    ) : null;

  if (isNative) {
    return (
      <span className="pg-select" data-width={wide} data-native="" ref={box}>
        {prefix === undefined ? null : (
          <span className="pg-select-prefix" aria-hidden="true">
            {text(prefix)}
          </span>
        )}
        <select
          {...common}
          className="pg-select-trigger"
          aria-label={field ? undefined : text(label)}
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
          {missing ? (
            <option className="pg-select-option" value={value} hidden>
              {text(missingText)}
            </option>
          ) : null}
          {groups.map((group) => {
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
        {sent}
      </span>
    );
  }

  return (
    // Read after its button, though it is drawn at the end of the page.
    <span className="pg-select" data-width={wide} ref={box} aria-owns={open ? listId : undefined}>
      <button
        {...common}
        {...press}
        ref={trigger}
        type="button"
        className="pg-select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={field ? undefined : text(cx(label))}
        aria-labelledby={field?.labelId}
        onKeyDown={(event) => {
          press.onKeyDown(event);
          if (open || disabled || event.defaultPrevented) return;
          // As in the browser's own: letters choose without opening it.
          const flat = groups.flatMap((group) => group.items);
          const names = flat.map(nameToFind(text));
          const found = typeahead.find(event, names, chosen ? flat.indexOf(chosen) : -1);
          if (found !== -1) pick(flat[found]?.value ?? null);
          if (event.key === " " && typeahead.isTyping(event)) event.preventDefault();
        }}
      >
        {lead}
        <span className="pg-select-value">
          <span className="pg-select-text">{text(shown)}</span>
          {/* Keeps the width of the longest option, so choosing moves nothing. */}
          {wide === "content" ? (
            <span className="pg-select-sizer" aria-hidden="true">
              {options.map((option) => (
                <span
                  className="pg-select-size"
                  key={option.value}
                  data-text={text(option.label)}
                />
              ))}
            </span>
          ) : null}
        </span>
        <IconChevronDown className="pg-select-arrow" size={14} />
      </button>
      {sent}
      {open ? (
        <Portal className="pg-select-portal">
          <List
            id={listId}
            name={field ? { "aria-labelledby": field.labelId } : { "aria-label": text(cx(label)) }}
            groups={groups}
            value={value}
            by={by}
            held={held}
            opener={trigger}
            close={() => setOpen(false)}
            pick={(next) => {
              setOpen(false);
              pick(next);
            }}
          />
        </Portal>
      ) : null}
    </span>
  );
}

const nameToFind = (text: (label: string) => string) => (option: SelectOption) =>
  isGiven(option.disabledReason) ? "" : text(option.label);

interface ListProps {
  id: string;
  name: AriaAttributes;
  groups: readonly OptionGroup<SelectOption>[];
  value: string | null;
  by: OpenedBy;
  held: Held;
  opener: RefObject<HTMLButtonElement | null>;
  close: () => void;
  pick: (value: string) => void;
}

/** The open list. */
function List({ id, name, groups, value, by, held, opener, close, pick }: ListProps): ReactElement {
  const text = useText();
  const positioner = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useListLayer(popup, opener, close);
  usePlace(opener, positioner, { align: "start", modal: true });
  useRelease(popup, held);
  useFirstFocus(popup, by);
  useFocusBack(popup, opener);
  const nameOf = nameToFind(text);
  const items = groups.flatMap((group) =>
    group.items.map((option) => ({ id: option.value, name: nameOf(option) })),
  );
  const keys = useItems({ popup, opener, items, loop: false, close });
  return (
    <div className="pg-select-positioner" ref={positioner} role="presentation">
      <div
        className="pg-popup-outside"
        aria-hidden="true"
        onMouseDown={(event) => event.preventDefault()}
        onClick={close}
      />
      <div
        {...keys}
        {...name}
        ref={popup}
        id={id}
        className="pg-select-popup"
        role="listbox"
        tabIndex={-1}
      >
        <FieldContext value={null}>
          {groups.map((group, index) => {
            const children = group.items.map((option) => {
              const selected = option.value === value;
              const blocked = isGiven(option.disabledReason);
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the list answers for the keys of all its options.
                <div
                  className="pg-select-option"
                  key={option.value}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  data-selected={selected ? "" : undefined}
                  aria-disabled={blocked || undefined}
                  data-disabled={blocked ? "" : undefined}
                  onClick={blocked ? undefined : () => pick(option.value)}
                >
                  <span className="pg-select-tick">
                    {selected ? (
                      <span className="pg-select-mark" aria-hidden="true">
                        <IconCheck size={14} />
                      </span>
                    ) : null}
                  </span>
                  <span className="pg-select-words">
                    <span className="pg-select-label">{option.content ?? text(option.label)}</span>
                    {blocked ? (
                      <span className="pg-select-reason"> {text(option.disabledReason)}</span>
                    ) : null}
                  </span>
                </div>
              );
            });
            if (group.name === null) return children;
            const headingId = `${id}${index}`;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a fieldset inside a list is not a group of options.
              <div
                className="pg-select-group"
                key={group.name}
                role="group"
                aria-labelledby={headingId}
              >
                <div className="pg-select-heading" id={headingId} aria-hidden="true">
                  {text(group.name)}
                </div>
                {children}
              </div>
            );
          })}
        </FieldContext>
      </div>
    </div>
  );
}
