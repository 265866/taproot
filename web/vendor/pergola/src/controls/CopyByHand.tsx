import { type ReactElement, useRef } from "react";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { DialogFrame } from "./DialogFrame";

export interface CopyByHandProps {
  /** What is copied, for the title. */
  name: string;
  value: string;
  open: boolean;
  onClose: () => void;
  onClosed: () => void;
}

/** Shows a value that the browser refuses to copy, selected. Only fetched once that happens. */
export function CopyByHand({
  name,
  value,
  open,
  onClose,
  onClosed,
}: CopyByHandProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <DialogFrame
      size="sm"
      open={open}
      onClose={onClose}
      onClosed={onClosed}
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
        value={value}
        aria-label={text(name)}
        onFocus={(event) => event.currentTarget.select()}
      />
    </DialogFrame>
  );
}
