import type { ReactElement, ReactNode, RefObject } from "react";
import { DialogFrame } from "./DialogFrame";

/** What asked the dialog to close. */
export type CloseReason = "escape" | "outside" | "close-button";

export interface DialogProps {
  /** Always controlled, so a URL can own it. No trigger is needed. */
  open: boolean;
  /**
   * The person asked to close it. Nothing closes until `open` turns false, so ignoring the call
   * keeps it open.
   */
  onClose: (reason: CloseReason) => void;
  title: string;
  icon?: ReactNode | undefined;
  /** One or two sentences under the title. Longer text belongs in the body. */
  description?: ReactNode | undefined;
  /** 400, 560, 760 or 960px. A phone always gets the full width. Defaults to "md". */
  size?: "sm" | "md" | "lg" | "xl" | undefined;
  /** Buttons. They stay on screen while the body scrolls, and stack on a phone. */
  footer?: ReactNode | undefined;
  /** Urgent status between the body and the footer, inside the focus trap. */
  status?: ReactNode | undefined;
  /** Something is running. Escape, the outside and the close button all stop working. */
  busy?: boolean | undefined;
  /** Whether a press outside asks to close. Defaults to false, so typed text is safe. */
  closeOnOutside?: boolean | undefined;
  /** Whether Escape asks to close. Defaults to true. */
  closeOnEscape?: boolean | undefined;
  /** What gets focus first. Defaults to the dialog itself, never a button in the footer. */
  initialFocus?: RefObject<HTMLElement | null> | undefined;
  /** What gets focus after. Defaults to whatever had it before. */
  finalFocus?: RefObject<HTMLElement | null> | undefined;
  /** "none" lets the content reach the edges, for a table or a picture. Defaults to "normal". */
  padding?: "normal" | "none" | undefined;
  /** Runs once it has finished closing, for clearing what it showed. */
  onClosed?: (() => void) | undefined;
  children?: ReactNode | undefined;
}

/** A modal dialog. On a phone it rises from the bottom. The app decides whether it may close. */
export function Dialog(props: DialogProps): ReactElement | null {
  return <DialogFrame {...props} />;
}
