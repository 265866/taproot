import { type ReactElement, type ReactNode, useId, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { Spinner } from "../content/Spinner";
import { PHONE_QUERY, useMediaQuery } from "../hooks/useMediaQuery";
import { IconCheck, IconExternalLink } from "../lib/icons";
import type { ActionItem } from "../lib/types";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { FieldContext, isGiven } from "./field";
import { markPlace, returnTo } from "./focus";
import type { MenuChoice, MenuEntry, MenuHeading, MenuNote } from "./Menu";
import type { DrawMenu, MenuPopupProps } from "./MenuButton";
import {
  Portal,
  useFirstFocus,
  useFocusBack,
  useItems,
  useListLayer,
  usePlace,
  useRelease,
} from "./popup";

const isAction = (entry: MenuEntry): entry is ActionItem => !("kind" in entry);

interface MenuSection {
  id: string;
  heading: MenuHeading | null;
  /** A line above it. */
  divided: boolean;
  entries: (ActionItem | MenuNote | MenuChoice)[];
}

/** Splits the entries at headings and separators, and moves what is destructive to the end. */
function toSections(items: readonly MenuEntry[]): MenuSection[] {
  const sections: MenuSection[] = [{ id: "first", heading: null, divided: false, entries: [] }];
  const danger = items.filter((entry): entry is ActionItem => isAction(entry) && !!entry.danger);
  for (const entry of items) {
    if (isAction(entry) && entry.danger) continue;
    if ("kind" in entry && entry.kind === "separator") {
      sections.push({ id: entry.id, heading: null, divided: true, entries: [] });
    } else if ("kind" in entry && entry.kind === "heading") {
      const last = sections[sections.length - 1];
      const divided = last?.divided === true && last.entries.length === 0;
      if (divided) sections.pop();
      sections.push({ id: entry.id, heading: entry, divided, entries: [] });
    } else sections[sections.length - 1]?.entries.push(entry);
  }
  if (danger.length > 0) {
    sections.push({ id: "danger", heading: null, divided: true, entries: danger });
  }
  const filled = sections.filter((section) => section.entries.length > 0);
  return filled.map((section, index) => ({ ...section, divided: section.divided && index > 0 }));
}

/** Draws the open menu at the end of the page. */
export const drawMenu: DrawMenu = (props) => (
  <Portal className="pg-menu-portal">
    <Popup {...props} />
  </Portal>
);

function Popup({
  id,
  items,
  label,
  align,
  by,
  held,
  opener,
  setOpen,
}: MenuPopupProps): ReactElement {
  const text = useText();
  const phone = useMediaQuery(PHONE_QUERY);
  const positioner = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => toSections(items), [items]);
  const close = () => setOpen(false);
  useListLayer(popup, opener, close);
  usePlace(opener, positioner, { align, beside: !phone, modal: true });
  useRelease(popup, held);
  useFirstFocus(popup, by);
  useFocusBack(popup, opener);
  const all = sections.flatMap(({ entries }) =>
    entries.flatMap((entry) => {
      if (isAction(entry)) return { id: entry.id, name: text(entry.label) };
      if (entry.kind !== "choice") return [];
      return entry.options.map(({ value, label }) => ({
        id: `${entry.id} ${value}`,
        name: text(label),
      }));
    }),
  );
  const keys = useItems({ popup, opener, items: all, loop: true, close });

  // One icon or tick gives every row the same column, so the labels line up.
  const hasIcons = items.some((entry) =>
    isAction(entry) ? entry.busy || isGiven(entry.icon) : entry.kind === "choice",
  );

  /** Closes, gives focus back, and only then acts, so that an action can open a dialog. */
  const act = (run: (() => void) | undefined) => {
    flushSync(close);
    returnTo(markPlace(opener.current));
    run?.();
  };

  return (
    <div
      className="pg-menu-positioner"
      ref={positioner}
      data-sheet={phone || undefined}
      role="presentation"
    >
      <div
        className={phone ? "pg-menu-backdrop" : "pg-popup-outside"}
        aria-hidden="true"
        onMouseDown={(event) => event.preventDefault()}
        onClick={close}
      />
      <div
        {...keys}
        ref={popup}
        id={id}
        className="pg-menu"
        role="menu"
        tabIndex={-1}
        data-sheet={phone || undefined}
        aria-label={text(label)}
      >
        <FieldContext value={null}>
          {sections.map((section) => (
            <Group
              key={section.id}
              className="pg-menu-group"
              heading={section.heading ? text(section.heading.label) : null}
              divided={section.divided}
            >
              {section.entries.map((entry) => {
                if (isAction(entry)) {
                  return (
                    <Action
                      key={entry.id}
                      item={entry}
                      hasIcons={hasIcons}
                      act={act}
                      close={close}
                    />
                  );
                }
                if (entry.kind === "choice") {
                  return <Choice key={entry.id} choice={entry} act={act} />;
                }
                return (
                  <div className="pg-menu-note" key={entry.id}>
                    {text(entry.content)}
                  </div>
                );
              })}
            </Group>
          ))}
        </FieldContext>
      </div>
    </div>
  );
}

/** Items with a name over them, which a screen reader says once, on the way in. */
function Group({
  className,
  heading,
  divided = false,
  children,
}: {
  className: string;
  heading: string | null;
  divided?: boolean | undefined;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset inside a menu is not a group of items.
    <div className={className} role="group" aria-labelledby={heading === null ? undefined : id}>
      {divided ? <hr className="pg-menu-separator" /> : null}
      {heading === null ? null : (
        <div className="pg-menu-heading" id={id} aria-hidden="true">
          {heading}
        </div>
      )}
      {children}
    </div>
  );
}

function Words({
  id,
  label,
  reason,
}: {
  id: string;
  label: string;
  reason: string | undefined;
}): ReactElement {
  const text = useText();
  return (
    <span className="pg-menu-item-words">
      <span className="pg-menu-item-label" id={`${id}label`}>
        {text(label)}
      </span>
      {isGiven(reason) ? (
        <span className="pg-menu-item-reason" id={`${id}reason`}>
          {text(reason)}
        </span>
      ) : null}
    </span>
  );
}

const BLOCKED = { "aria-disabled": true, "data-disabled": "" };

/** Names an item by its label alone, and describes it by its reason. */
const named = (id: string, reason: string | undefined) =>
  isGiven(reason)
    ? { "aria-labelledby": `${id}label`, "aria-describedby": `${id}reason` }
    : undefined;

function Action({
  item,
  hasIcons,
  act,
  close,
}: {
  item: ActionItem;
  hasIcons: boolean;
  act: (run: (() => void) | undefined) => void;
  close: () => void;
}): ReactElement {
  const labels = useLabels();
  const id = useId();
  const { label, icon, danger, busy, disabledReason, href, external, download } = item;
  const blocked = busy || isGiven(disabledReason);
  const content = (
    <>
      {hasIcons ? (
        <span className="pg-menu-item-icon">{busy ? <Spinner size={14} /> : icon}</span>
      ) : null}
      <Words id={id} label={label} reason={disabledReason} />
    </>
  );
  const looks = {
    className: "pg-menu-item",
    "data-danger": danger || undefined,
    "aria-busy": busy || undefined,
    ...named(id, disabledReason),
  };
  if (href !== undefined && !blocked) {
    return (
      <Link
        {...looks}
        role="menuitem"
        tabIndex={-1}
        href={href}
        external={external}
        {...(download === undefined ? {} : { download })}
        onClick={() => {
          item.onSelect?.();
          close();
        }}
      >
        {content}
        {external ? (
          <>
            <span className="pg-sr-only"> {labels.newTab}</span>
            <IconExternalLink className="pg-menu-item-end" size={13} />
          </>
        ) : null}
      </Link>
    );
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the menu answers for the keys of all its items.
    <div
      {...looks}
      role="menuitem"
      tabIndex={-1}
      {...(blocked ? BLOCKED : {})}
      onClick={blocked ? undefined : () => act(item.onSelect)}
    >
      {content}
    </div>
  );
}

function Choice({
  choice,
  act,
}: {
  choice: MenuChoice;
  act: (run: (() => void) | undefined) => void;
}): ReactElement {
  const text = useText();
  const id = useId();
  return (
    <Group className="pg-menu-choice" heading={text(choice.label)}>
      {choice.options.map((option, index) => {
        const blocked = isGiven(option.disabledReason);
        const chosen = option.value === choice.value;
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the menu answers for the keys of all its items.
          <div
            className="pg-menu-item"
            key={option.value}
            role="menuitemradio"
            tabIndex={-1}
            aria-checked={chosen}
            {...(blocked ? BLOCKED : {})}
            onClick={blocked ? undefined : () => act(() => choice.onChange(option.value))}
            {...named(`${id}${index}`, option.disabledReason)}
          >
            <span className="pg-menu-item-icon">
              {chosen ? (
                <span className="pg-menu-item-tick" aria-hidden="true">
                  <IconCheck size={14} />
                </span>
              ) : null}
            </span>
            <Words id={`${id}${index}`} label={option.label} reason={option.disabledReason} />
          </div>
        );
      })}
    </Group>
  );
}
