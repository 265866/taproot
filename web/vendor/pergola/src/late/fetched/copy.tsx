import { type ReactElement, useEffect } from "react";
import type { CopyByHandProps } from "../../controls/CopyByHand";
import { Gone } from "../../controls/Gone";
import { useAhead } from "./ahead";

type Shown = (props: CopyByHandProps) => ReactElement | null;

const load = async (): Promise<Shown> => (await import("../../controls/CopyByHand")).CopyByHand;

/** Closes at once, as it has nothing that would have to end first. */
function GoneByHand({ open, onClose, onClosed }: CopyByHandProps): ReactElement | null {
  useEffect(() => {
    if (!open) onClosed();
  }, [open, onClosed]);
  return open ? <Gone onClose={onClose} /> : null;
}

/** A message that it is gone needs no text, so that is not kept for it. */
export const loadCopyByHand = (kept: CopyByHandProps["kept"]): Promise<Shown> =>
  load().catch((error: unknown) => {
    kept.text = "";
    reportError(error);
    return GoneByHand;
  });

/** On plain HTTP a browser may well refuse to copy. Anywhere else it hardly ever does. */
export const useCopyAhead = (): void =>
  useAhead(load, typeof window !== "undefined" && !window.isSecureContext);
