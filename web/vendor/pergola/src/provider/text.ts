import { type ReactNode, useContext } from "react";
import { PergolaContext } from "./context";

/** Changes text just before it is shown, such as hiding email addresses. */
export type FormatText = (text: string) => string;

export interface ApplyText {
  (value: string): string;
  (value: string | undefined): string | undefined;
  (value: ReactNode): ReactNode;
}

/**
 * Applies the provider's `formatText` to what a part shows. Strings and arrays of strings change.
 * An element is returned as it is, because the app wrote its text. Parts use this for every string
 * from the app, `aria-label` and `title` included.
 */
export function useText(): ApplyText {
  const { formatText } = useContext(PergolaContext);
  const apply = (value: ReactNode): ReactNode => {
    if (!formatText) return value;
    if (typeof value === "string") return formatText(value);
    if (Array.isArray(value)) return value.map(apply);
    return value;
  };
  return apply as ApplyText;
}
