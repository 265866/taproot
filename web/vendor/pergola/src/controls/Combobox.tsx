import {
  type AriaAttributes,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Spinner } from "../content/Spinner";
import { cx } from "../lib/cx";
import { useEarly } from "../lib/hydrating";
import { IconCheck, IconChevronDown, IconPlus, IconSearch } from "../lib/icons";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { FieldContext, isGiven, useOwnField } from "./field";
import { markPlace, returnTo } from "./focus";
import { type OptionGroup, toGroups } from "./options";
import {
  itemAt,
  itemsIn,
  moveTo,
  Portal,
  useFocusBack,
  useListLayer,
  usePlace,
  useRelease,
} from "./popup";
import { type Held, usePress } from "./press";
import { useBothRefs } from "./refs";

export interface ComboboxOption {
  value: string;
  /** Plain text. It is what typing matches, unless `search` is given. */
  label: string;
  /** Richer content for the list, such as chips. */
  content?: ReactNode | undefined;
  /** More words that find it. */
  search?: string | undefined;
  /** A second line. Never shortened, because it may be a full address. */
  detail?: ReactNode | undefined;
  /** A muted column at the end. */
  hint?: ReactNode | undefined;
  group?: string | undefined;
  disabledReason?: string | undefined;
}

interface ComboboxBase {
  ref?: Ref<HTMLElement> | undefined;
  options: readonly ComboboxOption[];
  /** The accessible name, outside a `FormField`. */
  label?: string | undefined;
  placeholder?: string | undefined;
  /** Replaces the match. The default finds every typed word, in any order, ignoring case. */
  filter?: ((option: ComboboxOption, query: string) => boolean) | undefined;
  /** Shown when nothing matches. Defaults to the "noMatch" label. */
  empty?: ReactNode | undefined;
  loading?: boolean | undefined;
  mono?: boolean | undefined;
  size?: ControlSize | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  defaultOpen?: boolean | undefined;
}

/** Picks one of the options. */
export interface ComboboxPickProps extends ComboboxBase {
  mode?: "pick" | undefined;
  value: string | null;
  onChange: (value: string) => void;
  /** "button" opens a list with a search field in it. "input" types in place. Defaults to "button". */
  trigger?: "button" | "input" | undefined;
  /** What the closed control shows. Defaults to the option's label. */
  display?: ReactNode | undefined;
  /** The text for a value that is not among the options, such as a pinned older version. */
  missingLabel?: ((value: string) => string) | undefined;
  /** Hides the search field while there are fewer options than this. Defaults to 8. */
  searchFrom?: number | undefined;
  /** Adds a last option that makes a new one from the typed text. */
  onCreate?: ((text: string) => void) | undefined;
}

/** Takes any text and offers suggestions. */
export interface ComboboxFreeProps extends ComboboxBase {
  mode: "free";
  value: string;
  onChange: (value: string) => void;
  /** Called when a suggestion is chosen, not when it is typed. */
  onPick?: ((option: ComboboxOption) => void) | undefined;
}

export type ComboboxProps = ComboboxPickProps | ComboboxFreeProps;

/** Every typed word, in any order, ignoring case. It needs no `Intl`. */
function matches(option: ComboboxOption, query: string): boolean {
  const words = `${option.label} ${option.search ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => words.includes(word));
}

const countOf = (groups: readonly OptionGroup<ComboboxOption>[]) =>
  groups.reduce((sum, { items }) => sum + items.length, 0);

/** The last option, which makes a new one. No option of the app has this value. */
const CREATE = "\u0000create";

/** For the box around the field, which has its border. */
const lookOf = ({ size = "md" }: { size?: ControlSize | undefined }, control: AriaAttributes) => ({
  "data-size": size,
  "data-invalid": control["aria-invalid"] || undefined,
  "data-blocked": control["aria-disabled"] || undefined,
});

/** A choice from a long list, found by typing. */
export function Combobox(props: ComboboxProps): ReactElement {
  return props.mode === "free" ? <Free {...props} /> : <Pick {...props} />;
}

type Choices = ReturnType<typeof useChoices>;

/** What both kinds share: the query, the options it leaves, and the link to a field. */
function useChoices(props: ComboboxBase, filter = matches) {
  const labels = useLabels();
  const text = useText();
  const field = useOwnField();
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  // Null until someone types. A closed field always shows what is chosen.
  const [typed, setTyped] = useState<string | null>(null);
  if (open && props.disabled) setOpen(false);
  const popup = useRef<HTMLDivElement>(null);
  const drawn = useRef<Drawn>({ values: [], lit: null });
  const listId = useId();
  const { options, disabled, invalid, label } = props;
  const wanted = (typed ?? "").trim();
  const found = useMemo(
    () => (wanted === "" ? options : options.filter((option) => filter(option, wanted))),
    [options, wanted, filter],
  );
  const groups = useMemo(() => toGroups(found), [found]);
  return {
    open,
    setOpen: (next: boolean) => {
      setOpen(next && !disabled);
      if (!next) setTyped(null);
    },
    /** What a screen reader hears of the list, given how many options it shows. */
    spoken: (count: number) => {
      if (!open) return null;
      if (props.loading) return labels.loading;
      if (count > 0) return null;
      return typeof props.empty === "string" ? text(props.empty) : labels.noMatch;
    },
    wanted,
    typed,
    setTyped,
    groups,
    popup,
    drawn,
    listId,
    // Read after its field, though it is drawn at the end of the page.
    owns: open ? `${listId}popup` : undefined,
    name: field ? { "aria-labelledby": field.labelId } : { "aria-label": text(cx(label)) },
    control: {
      id: field?.control.id,
      "data-size": props.size ?? "md",
      "data-mono": props.mono || undefined,
      "aria-describedby": field?.control["aria-describedby"],
      "aria-invalid": invalid || field?.control["aria-invalid"] || undefined,
      "aria-required": field?.control["aria-required"],
      "aria-disabled": disabled || undefined,
    },
  };
}

/** Text typed into a field before the page's script came, and whether somebody is still in it. */
function useEarlyText(
  control: RefObject<HTMLElement | null>,
  drawn: string,
  take: (text: string, isInside: boolean) => void,
): void {
  useEarly(() => {
    const { current: field } = control;
    if (!(field instanceof HTMLInputElement) || field.value === drawn) return;
    take(field.value, field === document.activeElement);
  });
}

function Pick(props: ComboboxPickProps): ReactElement {
  const { value, onChange, trigger = "button", display, missingLabel, searchFrom = 8 } = props;
  const { ref, options, placeholder, filter, disabled = false, onCreate } = props;
  const labels = useLabels();
  const text = useText();
  const control = useRef<HTMLElement>(null);
  const setControl = useBothRefs<HTMLElement>(control, ref);
  const choices = useChoices(props, filter);
  const { open, setOpen, wanted, typed, setTyped, groups } = choices;

  const chosen = useMemo<ComboboxOption | null>(() => {
    if (value === null) return null;
    const listed = options.find((option) => option.value === value);
    return listed ?? { value, label: missingLabel?.(value) ?? labels.notInList };
  }, [value, options, missingLabel, labels]);

  const known = options.some(({ label }) => label.toLowerCase() === wanted.toLowerCase());
  const shown =
    onCreate && wanted !== "" && !known
      ? [
          ...groups,
          {
            name: null,
            items: [{ value: CREATE, label: labels.create(wanted) }],
          } satisfies OptionGroup<ComboboxOption>,
        ]
      : groups;
  const searches = options.length >= searchFrom || onCreate !== undefined;

  const create = () => {
    const name = wanted;
    // Focus goes back first, so that making the new option may open a dialog.
    flushSync(() => setOpen(false));
    returnTo(markPlace(control.current));
    onCreate?.(name);
  };

  const choose = (option: ComboboxOption) => {
    if (disabled) return;
    if (option.value === CREATE) create();
    else {
      setOpen(false);
      if (option.value !== value) onChange(option.value);
    }
  };
  const byFinger = useRef(false);
  const { press, held } = usePress(open, setOpen);
  const search = (query: string) => {
    setOpen(true);
    setTyped(query);
  };
  const type = (event: ChangeEvent<HTMLInputElement>) => search(event.currentTarget.value);
  const label = text(chosen?.label ?? "");
  useEarlyText(control, label, (query, isInside) => isInside && search(query));

  const list = (
    <List
      {...props}
      choices={choices}
      groups={shown}
      chosen={value}
      opener={control}
      choose={choose}
      typed={typed}
      byFinger={byFinger}
      held={held}
      head={
        trigger === "input"
          ? null
          : (input) => (
              <div className={searches ? "pg-combobox-search" : "pg-sr-only"}>
                <IconSearch className="pg-combobox-glass" size={14} />
                <input
                  {...PLAIN}
                  role="combobox"
                  {...choices.name}
                  {...input}
                  className="pg-combobox-input"
                  aria-expanded
                  value={typed ?? ""}
                  readOnly={!searches}
                  onChange={type}
                />
              </div>
            )
      }
    />
  );

  if (trigger === "input") {
    return (
      <span className="pg-combobox" data-trigger={trigger} aria-owns={choices.owns}>
        <span className="pg-combobox-box" {...lookOf(props, choices.control)}>
          <input
            {...PLAIN}
            role="combobox"
            {...choices.control}
            {...choices.name}
            ref={setControl}
            className="pg-combobox-input"
            placeholder={text(placeholder)}
            aria-expanded={open}
            aria-controls={open ? choices.listId : undefined}
            value={typed ?? label}
            readOnly={disabled}
            onChange={type}
            onClick={() => setOpen(true)}
            onKeyDown={(event) => keys(event, choices)}
            onBlur={() => setOpen(false)}
          />
          <IconChevronDown className="pg-combobox-arrow" size={14} />
        </span>
        <Spoken>{choices.spoken(countOf(shown))}</Spoken>
        {open ? list : null}
      </span>
    );
  }
  return (
    <span className="pg-combobox" data-trigger={trigger} aria-owns={choices.owns}>
      <button
        {...choices.control}
        {...choices.name}
        {...press}
        ref={setControl}
        type="button"
        className="pg-combobox-trigger"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={choices.owns}
        data-placeholder={(chosen === null && !isGiven(display)) || undefined}
        onPointerDown={({ pointerType }) => {
          byFinger.current = pointerType === "touch";
        }}
      >
        <span className="pg-combobox-value">
          {display ?? text(chosen?.label ?? placeholder ?? "")}
        </span>
        <IconChevronDown className="pg-combobox-arrow" size={14} />
      </button>
      <Spoken>{choices.spoken(countOf(shown))}</Spoken>
      {open ? list : null}
    </span>
  );
}

function Free(props: ComboboxFreeProps): ReactElement {
  const { ref, value, onChange, onPick, placeholder, filter, disabled = false } = props;
  const text = useText();
  const control = useRef<HTMLElement>(null);
  const setControl = useBothRefs<HTMLElement>(control, ref);
  const choices = useChoices(props, filter);
  const { open, setOpen, typed, setTyped, groups } = choices;
  const type = (next: string, isInside = true) => {
    onChange(next);
    if (!isInside) return;
    setOpen(true);
    setTyped(next);
  };
  useEarlyText(control, value, type);
  return (
    <span className="pg-combobox" data-trigger="input" aria-owns={choices.owns}>
      <span className="pg-combobox-box" {...lookOf(props, choices.control)}>
        <input
          {...PLAIN}
          role="combobox"
          {...choices.control}
          {...choices.name}
          ref={setControl}
          className="pg-combobox-input"
          placeholder={text(placeholder)}
          aria-expanded={open}
          aria-controls={open ? choices.listId : undefined}
          value={value}
          spellCheck={props.mono ? false : undefined}
          autoCorrect={undefined}
          autoCapitalize={props.mono ? "none" : undefined}
          readOnly={disabled}
          onChange={(event) => type(event.currentTarget.value)}
          onClick={() => setOpen(true)}
          onKeyDown={(event) => keys(event, choices, true)}
          onBlur={() => setOpen(false)}
        />
      </span>
      <Spoken>{choices.spoken(countOf(groups))}</Spoken>
      {open ? (
        <List
          {...props}
          choices={choices}
          groups={groups}
          chosen={value}
          opener={control}
          choose={(option) => {
            setOpen(false);
            onChange(option.value);
            onPick?.(option);
          }}
          typed={typed}
          free
          head={null}
        />
      ) : null}
    </span>
  );
}

/**
 * Says that nothing matches, or that more is coming. A screen reader hears only what changes in a
 * region that was there before, so it is in the page while the list is closed, and before the list.
 */
function Spoken({ children }: { children: ReactNode }): ReactElement {
  return (
    <span className="pg-sr-only" aria-live="polite">
      {children}
    </span>
  );
}

/** What every field here has. The browser's own suggestions would cover the list. */
const PLAIN = {
  type: "text",
  "aria-autocomplete": "list",
  "aria-haspopup": "listbox",
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "none",
  spellCheck: false,
} as const;

/** The options in the page, in order, and the one that Enter takes. An element may be drawn anew. */
interface Drawn {
  values: readonly string[];
  lit: string | null;
}

type Listed = Pick<Choices, "popup" | "drawn">;

const LIT = "data-highlighted";

/**
 * Marks one option while focus stays in the field. Only attributes change, so moving through a long
 * list draws nothing again.
 */
function lightUp({ popup, drawn }: Listed, value: string | null, scroll = true): void {
  drawn.current.lit = value;
  const items = itemsIn(popup.current);
  const option = value === null ? null : (items[drawn.current.values.indexOf(value)] ?? null);
  const before = items.find((item) => item.hasAttribute(LIT));
  if (before !== option) {
    before?.removeAttribute(LIT);
    option?.setAttribute(LIT, "");
  }
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && field.getAttribute("role") === "combobox") {
    if (option) field.setAttribute("aria-activedescendant", option.id);
    else field.removeAttribute("aria-activedescendant");
  }
  if (scroll) option?.scrollIntoView?.({ block: "nearest" });
}

/** The keys of a field with a list. In free text, the arrows also stop at the text itself. */
function keys(
  event: KeyboardEvent<HTMLInputElement>,
  { open, setOpen, ...list }: Listed & Pick<Choices, "open" | "setOpen">,
  free = false,
): void {
  const { key, currentTarget: field } = event;
  if (event.nativeEvent.isComposing || event.defaultPrevented) return;
  if (!open) {
    if (key !== "ArrowDown" && key !== "ArrowUp") return;
    event.preventDefault();
    setOpen(true);
    return;
  }
  const { values, lit } = list.drawn.current;
  const at = lit === null ? -1 : values.indexOf(lit);
  // Nothing can be typed where there is no search field, so a space chooses, as in a Select.
  if (key === "Enter" || (key === " " && field.readOnly)) {
    // Text that is taken as it is may also send the form.
    if (at !== -1 || !free) event.preventDefault();
    if (at === -1) setOpen(false);
    else itemsIn(list.popup.current)[at]?.click();
    return;
  }
  // Home and End move in the text, when there is any.
  if ((key === "Home" || key === "End") && field.value !== "") return;
  const leaves =
    free && ((key === "ArrowUp" && at === 0) || (key === "ArrowDown" && at === values.length - 1));
  const next = moveTo(key, at, values.length, true);
  if (next === null) return;
  event.preventDefault();
  lightUp(list, leaves && at !== -1 ? null : (values[next] ?? null));
}

interface ListProps extends ComboboxBase {
  choices: Choices;
  groups: readonly OptionGroup<ComboboxOption>[];
  /** The value that is chosen now. */
  chosen: string | null;
  opener: RefObject<HTMLElement | null>;
  choose: (option: ComboboxOption) => void;
  /** What has been typed to find an option. The first match lights up, except in free text. */
  typed: string | null;
  free?: boolean | undefined;
  /** A finger opened it. The search field then waits, or the phone's keyboard would cover the list. */
  byFinger?: RefObject<boolean> | undefined;
  held?: Held | undefined;
  /** Draws a search field. With one, the popup is a dialog and needs the control's name. */
  head: ((input: object) => ReactNode) | null;
}

function List(props: ListProps): ReactElement {
  return (
    <Portal className="pg-combobox-portal">
      <OpenList {...props} />
    </Portal>
  );
}

function OpenList({
  choices,
  groups,
  chosen,
  opener,
  choose,
  typed,
  free,
  byFinger,
  held,
  head,
  loading,
  empty,
  mono,
}: ListProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const positioner = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { popup, drawn, setOpen, listId, name } = choices;
  const close = () => setOpen(false);
  useListLayer(popup, opener, close);
  useRelease(popup, held);
  usePlace(opener, positioner, { align: "start", modal: false });
  useFocusBack(popup, opener);

  useLayoutEffect(() => {
    const target = byFinger?.current ? popup.current : field.current;
    target?.focus({ preventScroll: true });
  }, [popup, byFinger]);

  // After focus has come, and again whenever other options are drawn. A new query starts at the first
  // match. The same query stays where it was, if that is still there.
  const count = countOf(groups);
  const asked = useRef<string | null | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `groups` stands for the options drawn.
  useLayoutEffect(() => {
    const values = groups.flatMap((group) => group.items.map(({ value }) => value));
    const has = (value: string | null) => value !== null && values.includes(value);
    const stays = asked.current === typed && has(drawn.current.lit);
    const first = typed?.trim() ? (free ? null : (values[0] ?? null)) : has(chosen) ? chosen : null;
    asked.current = typed;
    drawn.current.values = values;
    lightUp(choices, stays ? drawn.current.lit : first, !stays);
  }, [popup, typed, groups, free]);
  useLayoutEffect(() => {
    const { current: control } = opener;
    return () => control?.removeAttribute("aria-activedescendant");
  }, [opener]);

  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    const leave = ({ target }: MouseEvent) => {
      if (!(target instanceof Node)) return;
      if (popup.current?.contains(target) || opener.current?.contains(target)) return;
      latest.current();
    };
    // Last of all, so that a dialog under it knows the press was for the list.
    document.addEventListener("mousedown", leave);
    return () => document.removeEventListener("mousedown", leave);
  }, [popup, opener]);

  return (
    <div className="pg-combobox-positioner" ref={positioner} role="presentation">
      <div
        ref={popup}
        id={`${listId}popup`}
        className="pg-combobox-popup"
        role={head ? "dialog" : "presentation"}
        tabIndex={-1}
        data-mono={mono || undefined}
        {...(head ? name : {})}
      >
        <FieldContext value={null}>
          {head?.({
            ref: field,
            "aria-controls": listId,
            onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
              if (event.key === "Tab") {
                // From the control, so that the key goes on to what is beside it.
                opener.current?.focus({ preventScroll: true });
                close();
              } else keys(event, { open: true, setOpen, popup, drawn });
            },
          })}
          {loading ? (
            <div className="pg-combobox-loading">
              <Spinner size={13} /> {labels.loading}
            </div>
          ) : count > 0 ? null : (
            <div className="pg-combobox-none">{isGiven(empty) ? text(empty) : labels.noMatch}</div>
          )}
          <div
            id={listId}
            className="pg-combobox-list"
            role="listbox"
            tabIndex={-1}
            {...name}
            // A press here must not take focus from the field.
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={(event: PointerEvent) => {
              const option = itemAt(event.target);
              if (event.pointerType === "touch" || !option) return;
              const at = itemsIn(popup.current).indexOf(option);
              lightUp(choices, drawn.current.values[at] ?? null, false);
            }}
            onPointerLeave={() => lightUp(choices, null)}
          >
            {groups.map((group, index) => {
              // By place, because a value may be anything, spaces included.
              const first = countOf(groups.slice(0, index));
              const rows = group.items.map((option, place) => (
                <Option
                  key={option.value}
                  id={`${listId}option${first + place}`}
                  option={option}
                  selected={option.value === chosen}
                  choose={choose}
                />
              ));
              if (group.name === null) return rows;
              const headingId = `${listId}group${index}`;
              return (
                // biome-ignore lint/a11y/useSemanticElements: a fieldset inside a list is not a group of options.
                <div
                  className="pg-combobox-group"
                  key={group.name}
                  role="group"
                  aria-labelledby={headingId}
                >
                  <div className="pg-combobox-heading" id={headingId} aria-hidden="true">
                    {text(group.name)}
                  </div>
                  {rows}
                </div>
              );
            })}
          </div>
        </FieldContext>
      </div>
    </div>
  );
}

function Option({
  id,
  option,
  selected,
  choose,
}: {
  id: string;
  option: ComboboxOption;
  selected: boolean;
  choose: (option: ComboboxOption) => void;
}): ReactElement {
  const text = useText();
  const creates = option.value === CREATE;
  const blocked = isGiven(option.disabledReason);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field answers for the keys of the whole list.
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the field, which names this one.
    <div
      id={id}
      className={cx("pg-combobox-option", creates && "pg-combobox-create")}
      role="option"
      aria-selected={selected}
      data-selected={selected ? "" : undefined}
      aria-disabled={blocked || undefined}
      data-disabled={blocked ? "" : undefined}
      onClick={blocked ? undefined : () => choose(option)}
    >
      <span className="pg-combobox-tick">
        {creates ? (
          <IconPlus size={14} />
        ) : selected ? (
          <span className="pg-combobox-mark" aria-hidden="true">
            <IconCheck size={14} />
          </span>
        ) : null}
      </span>
      <span className="pg-combobox-words">
        <span className="pg-combobox-label">{option.content ?? text(option.label)}</span>
        {isGiven(option.detail) ? (
          <span className="pg-combobox-detail"> {text(option.detail)}</span>
        ) : null}
        {blocked ? (
          <span className="pg-combobox-reason"> {text(option.disabledReason)}</span>
        ) : null}
      </span>
      {isGiven(option.hint) ? <span className="pg-combobox-hint"> {text(option.hint)}</span> : null}
    </div>
  );
}
