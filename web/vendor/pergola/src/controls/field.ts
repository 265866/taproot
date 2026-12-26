import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { FieldControlProps } from "./FormField";

export interface FieldContextValue {
  control: FieldControlProps;
  labelId: string;
  /** The field already says what is wrong, so a control inside keeps its own message to itself. */
  hasError: boolean;
  /** What is set in it is on its way to the server. */
  isSaving?: boolean | undefined;
  /** Says that a control in it takes the field's id, until the returned function is called. */
  claim: () => () => void;
}

/** Set by `FormField` and `SettingRow`, and emptied by popups, whose content is not in the field. */
export const FieldContext = createContext<FieldContextValue | null>(null);

export const useField = (): FieldContextValue | null => useContext(FieldContext);

/** The field around a control that takes its id. A press on the field's label then means this control. */
export function useOwnField(): FieldContextValue | null {
  const field = useField();
  const claim = field?.claim;
  useLayoutEffect(() => claim?.(), [claim]);
  return field;
}

/**
 * For the field itself: whether a control in it takes its id. A fact or a group of buttons does not, and a
 * `<label>` would then belong to nothing.
 */
export function useClaims(): Pick<FieldContextValue, "claim"> & { isClaimed: boolean } {
  const count = useRef(0);
  const [isClaimed, setClaimed] = useState(true);
  const claim = useCallback(() => {
    count.current += 1;
    setClaimed(true);
    return () => {
      count.current -= 1;
      setClaimed(count.current > 0);
    };
  }, []);
  // The controls inside have said so by now.
  useLayoutEffect(() => setClaimed(count.current > 0), []);
  return { claim, isClaimed };
}

/** Whether a node draws anything, so nothing points at an empty message. */
export function isGiven(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== true && node !== "";
}
