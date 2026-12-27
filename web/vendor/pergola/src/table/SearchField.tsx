import {
  type KeyboardEvent,
  type ReactElement,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import { Spinner } from "../content/Spinner";
import { IconButton } from "../controls/IconButton";
import { useBothRefs } from "../controls/refs";
import { Keys } from "../controls/ShortcutSheet";
import { useShortcuts } from "../hooks/useShortcuts";
import { useEarly } from "../lib/hydrating";
import { IconSearch, IconX } from "../lib/icons";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface SearchFieldProps {
  ref?: Ref<HTMLInputElement> | undefined;
  value: string;
  onChange: (value: string) => void;
  /** Names it, and is the placeholder unless one is given: "Search items". */
  label: string;
  placeholder?: string | undefined;
  /**
   * Waits this long after the last key before calling `onChange`, for a search on a server. Enter
   * and leaving the field do not wait. Defaults to 0.
   */
  settle?: number | undefined;
  /** Enter, such as to open the first match. */
  onEnter?: ((value: string) => void) | undefined;
  /**
   * Runs before the field's own keys. Prevent the default to keep a key, such as an arrow that brings an
   * older search back.
   */
  onKeyDown?: ((event: KeyboardEvent<HTMLInputElement>) => void) | undefined;
  /** A key that focuses it from anywhere on the page, usually "/". Shown inside while it is empty. */
  shortcut?: string | undefined;
  /** A search is running. */
  busy?: boolean | undefined;
  size?: ControlSize | undefined;
}

interface Draft {
  /** What was typed, while the app does not have it as its value yet. */
  text: string | null;
  /** Sent to the app, and not seen coming back as its value yet. */
  sent: readonly string[];
  /** Sent before what the app has given back since. If one of these comes now, it comes too late. */
  past: readonly string[];
  /** The app's value when this was worked out. */
  seen: string;
}

/**
 * What the field shows. The app may be slow to give a value back, and typing goes on meanwhile, so
 * its answer to an earlier key never replaces a later one, even when it comes after the answer to that.
 * The app then hears the newest text again. Any other new value replaces it.
 */
function follow(draft: Draft, value: string): Draft {
  if (draft.seen === value) return draft;
  const echo = draft.sent.indexOf(value);
  if (echo === -1 && draft.past.includes(value)) {
    return { ...draft, text: draft.text ?? draft.seen, seen: value };
  }
  if (echo === -1) return { text: null, sent: [], past: [], seen: value };
  return {
    text: draft.text === value ? null : draft.text,
    sent: draft.sent.slice(echo + 1),
    past: [...draft.past, ...draft.sent.slice(0, echo)],
    seen: value,
  };
}

/** A search box with a clear button. Escape clears it, and a second Escape leaves it. */
export function SearchField({
  ref,
  value,
  onChange,
  label,
  placeholder,
  settle = 0,
  onEnter,
  onKeyDown,
  shortcut,
  busy = false,
  size = "md",
}: SearchFieldProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const input = useRef<HTMLInputElement>(null);
  const setInput = useBothRefs<HTMLInputElement>(input, ref);

  const [kept, setDraft] = useState<Draft>({
    text: null,
    sent: [],
    past: [],
    seen: value,
  });
  const draft = follow(kept, value);
  if (draft !== kept) setDraft(draft);
  const shown = draft.text ?? value;
  const waiting = shown !== (draft.sent[draft.sent.length - 1] ?? value);

  const send = (next: string) => {
    setDraft({ ...draft, text: next, sent: [...draft.sent, next] });
    onChange(next);
  };
  const flush = () => {
    if (waiting) send(shown);
  };
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: each key starts the wait again.
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => latest.current(), settle);
    return () => clearTimeout(timer);
  }, [waiting, shown, settle]);

  const type = (next: string) => {
    if (settle > 0) setDraft({ ...draft, text: next });
    else send(next);
  };
  useEarly(() => {
    const typed = input.current?.value ?? shown;
    if (typed !== shown) type(typed);
  });
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // While a character is being composed, Enter and Escape belong to that.
    // Safari ends composing before the key that ended it, and marks that key 229.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    onKeyDown?.(event);
    if (event.defaultPrevented) {
      // The app does something of its own, such as going back to an older text. That is no late answer.
      setDraft({ ...draft, past: [] });
      return;
    }
    if (event.key === "Enter") {
      flush();
      onEnter?.(shown);
    } else if (event.key === "Escape") {
      if (shown === "") {
        event.currentTarget.blur();
        return;
      }
      // The first Escape is used up here, so a dialog around the field stays open.
      event.preventDefault();
      event.stopPropagation();
      send("");
    }
  };

  useShortcuts(
    shortcut === undefined
      ? []
      : [
          {
            keys: shortcut,
            label: text(label),
            run: () => {
              input.current?.focus();
              input.current?.select();
            },
          },
        ],
    shortcut !== undefined,
  );

  return (
    <div className="pg-search" data-size={size}>
      <span className="pg-search-icon">
        {busy ? <Spinner size={14} /> : <IconSearch size={14} />}
      </span>
      <input
        ref={setInput}
        type="search"
        className="pg-search-input"
        aria-label={text(label)}
        aria-busy={busy || undefined}
        aria-keyshortcuts={shortcut}
        placeholder={text(placeholder ?? label)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="search"
        value={shown}
        onChange={(event) => type(event.currentTarget.value)}
        onKeyDown={keyDown}
        onBlur={() => {
          // Whatever the app made of the last text is the truth once typing is over.
          if (waiting) send(shown);
          else setDraft({ text: null, sent: [], past: [], seen: value });
        }}
      />
      {shown === "" ? (
        shortcut === undefined ? null : (
          <span className="pg-search-hint" aria-hidden="true">
            <Keys keys={shortcut} />
          </span>
        )
      ) : (
        <IconButton
          size="sm"
          className="pg-search-clear"
          label={labels.clearSearch}
          icon={<IconX size={14} />}
          onClick={() => {
            send("");
            input.current?.focus();
          }}
        />
      )}
    </div>
  );
}
