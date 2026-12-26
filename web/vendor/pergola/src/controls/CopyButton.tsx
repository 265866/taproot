import { type ReactElement, useRef, useState } from "react";
import { type CopySource, type UseClipboard, useClipboard } from "../hooks/useClipboard";
import { IconCheck, IconCopy } from "../lib/icons";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { Button } from "./Button";
import { DialogFrame } from "./DialogFrame";
import { IconButton } from "./IconButton";

export interface CopyButtonProps {
  /** Exactly what is copied. Never read from the page. */
  value: CopySource;
  /** What is copied, for the accessible name: "Copy address". Defaults to the "copy" label. */
  label?: string | undefined;
  /** Shows the label beside the icon. */
  showLabel?: boolean | undefined;
  size?: ControlSize | undefined;
  /** Hides it until its row has the pointer or focus. Touch screens always show it. */
  quiet?: boolean | undefined;
  disabledReason?: string | undefined;
  onCopied?: (() => void) | undefined;
  /**
   * Copying is blocked. Without this, the button shows the whole value in a selected field, to copy
   * by hand.
   */
  onFailed?: (() => void) | undefined;
}

/** Copies a value and says whether it worked, in place and to a screen reader. */
export function CopyButton(props: CopyButtonProps): ReactElement {
  return <CopyControl {...props} clipboard={useClipboard()} />;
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
  const [byHand, setByHand] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const copied = clipboard.state === "copied";
  const name = label ?? labels.copy;
  const iconSize = size === "sm" ? 13 : 14;
  const icon = copied ? <IconCheck size={iconSize} /> : <IconCopy size={iconSize} />;

  const copy = async () => {
    if (await clipboard.copy(value)) {
      setTimes((count) => count + 1);
      onCopied?.();
      return;
    }
    if (onFailed) {
      onFailed();
      return;
    }
    try {
      setByHand(typeof value === "function" ? await value() : value);
      setOpen(true);
    } catch {
      // There is no value to show either. The state "failed" is all there is to say.
    }
  };

  return (
    <span className="pg-copy" data-quiet={quiet || undefined} data-state={clipboard.state}>
      {showLabel || disabledReason !== undefined ? (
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
        <DialogFrame
          size="sm"
          open={open}
          onClose={() => setOpen(false)}
          onClosed={() => setByHand(null)}
          closeOnOutside
          title={name}
          description={labels.copyBlocked}
          initialFocus={field}
        >
          <textarea
            className="pg-copy-value"
            ref={field}
            readOnly
            rows={3}
            value={byHand}
            aria-label={text(name)}
            onFocus={(event) => event.currentTarget.select()}
          />
        </DialogFrame>
      )}
    </span>
  );
}
