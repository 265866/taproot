import { type ComponentType, type ReactElement, useLayoutEffect, useRef, useState } from "react";
import { loadCopyByHand, useCopyAhead } from "#late/copy";
import {
  type CopySource,
  newestCopy,
  type UseClipboard,
  useClipboard,
  useTurn,
} from "../hooks/useClipboard";
import { IconCheck, IconCopy } from "../lib/icons";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { Button } from "./Button";
import type { CopyByHandProps } from "./CopyByHand";
import { IconButton } from "./IconButton";

export interface CopyButtonProps {
  /**
   * Exactly what is copied. Never read from the page. With another text the button is as if it was never pressed.
   * It cannot tell one function from another, so give it a `key` for what the function copies.
   */
  value: CopySource;
  /** What is copied, for the accessible name: "Copy address". Defaults to the "copy" label. */
  label?: string | undefined;
  /** Shows the label beside the icon. */
  showLabel?: boolean | undefined;
  size?: ControlSize | undefined;
  /** Hides it until its row has the pointer or focus. Touch screens always show it. */
  quiet?: boolean | undefined;
  disabledReason?: string | undefined;
  /**
   * Not called when the button has gone by then, has another `value`, or something else was copied on the page. The
   * same goes for `onFailed`.
   */
  onCopied?: (() => void) | undefined;
  /**
   * Copying is blocked. Without this, the button shows the whole value in a selected field, to copy
   * by hand.
   */
  onFailed?: (() => void) | undefined;
}

/** What it makes is made once, and an error too. Asked again for the same press, it might be another key. */
function once<Made>(make: () => Made): () => Made {
  let again: (() => Made) | null = null;
  return () => {
    if (!again) {
      try {
        const made = make();
        again = () => made;
      } catch (error) {
        again = () => {
          throw error;
        };
      }
    }
    return again();
  };
}

/** Copies a value and says whether it worked, in place and to a screen reader. */
export function CopyButton(props: CopyButtonProps): ReactElement {
  return <CopyControl {...props} clipboard={useClipboard(props.value)} />;
}

export interface CopyControlProps extends CopyButtonProps {
  clipboard: Pick<UseClipboard, "state" | "copy">;
}

/** The button without the clipboard, so its own part can be tried in a page that has none. */
export function CopyControl({
  clipboard,
  value,
  label,
  showLabel = false,
  size = "md",
  quiet = false,
  disabledReason,
  onCopied,
  onFailed,
}: CopyControlProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const [times, setTimes] = useState(0);
  const [byHand, setByHand] = useState<{
    kept: { text: string };
    turn: number;
    Shown: ComponentType<CopyByHandProps>;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const { turn, now } = useTurn(value);
  const isAllowed = disabledReason === undefined;
  const allowed = useRef(isAllowed);
  useLayoutEffect(() => {
    allowed.current = isAllowed;
  });
  useCopyAhead();
  const copied = clipboard.state === "copied";
  const name = label ?? labels.copy;
  const iconSize = size === "sm" ? 13 : 14;
  const icon = copied ? <IconCheck size={iconSize} /> : <IconCopy size={iconSize} />;

  const hasWords = showLabel || !isAllowed;

  const copy = async () => {
    const source = typeof value === "function" ? once(value) : value;
    const copying = clipboard.copy(source);
    const number = newestCopy();
    // Another value may stand here by now, or something else was copied. What came of this one is no longer news.
    const isOver = () => now.current !== turn || newestCopy() !== number;
    const isCopied = await copying;
    if (isOver()) return;
    if (isCopied) {
      setTimes((count) => count + 1);
      onCopied?.();
      return;
    }
    if (onFailed) {
      onFailed();
      return;
    }
    try {
      const kept = { text: await (typeof source === "function" ? source() : source) };
      const Shown = await loadCopyByHand(kept);
      if (isOver() || !allowed.current) return;
      setByHand({ kept, turn, Shown });
      setOpen(true);
    } catch {
      // There is no value to show either, or nothing to show it in. The state "failed" is all there is to say.
    }
  };

  return (
    <span
      className="pg-copy"
      // What it says of a failure is in here too, and would fade with it.
      data-quiet={(quiet && byHand === null) || undefined}
      data-icon={hasWords ? undefined : ""}
      data-state={clipboard.state}
    >
      {hasWords ? (
        <Button size={size} icon={icon} disabledReason={disabledReason} onClick={copy}>
          <span className="pg-copy-label" data-text={text(name)} data-other={labels.copied}>
            {copied ? labels.copied : text(name)}
          </span>
        </Button>
      ) : (
        <IconButton size={size} label={name} icon={icon} onClick={copy} />
      )}
      <span className="pg-copy-news pg-sr-only" role="status">
        {/* The same words twice are not news to a screen reader, so every other time differs. */}
        {copied ? `${labels.copied}${times % 2 === 0 ? "" : "\u00a0"}` : ""}
      </span>
      {byHand === null ? null : (
        <byHand.Shown
          name={name}
          kept={byHand.kept}
          open={open && byHand.turn === turn && isAllowed}
          onClose={() => setOpen(false)}
          onClosed={() => {
            byHand.kept.text = "";
            setByHand(null);
          }}
        />
      )}
    </span>
  );
}
