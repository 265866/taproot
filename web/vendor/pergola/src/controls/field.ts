import { createContext, type ReactNode, useContext } from "react";
import type { FieldControlProps } from "./FormField";

export interface FieldContextValue {
  control: FieldControlProps;
  labelId: string;
  /** The field already says what is wrong, so a control inside keeps its own message to itself. */
  hasError: boolean;
}

/** Set by `FormField` and `SettingRow`, and emptied by popups, whose content is not in the field. */
export const FieldContext = createContext<FieldContextValue | null>(null);

export const useField = (): FieldContextValue | null => useContext(FieldContext);

/** Whether a node draws anything, so nothing points at an empty message. */
export function isGiven(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== true && node !== "";
}
