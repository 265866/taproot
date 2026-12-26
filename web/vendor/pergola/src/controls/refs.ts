import { type Ref, type RefCallback, useCallback, useRef } from "react";

/** Gives an element to a ref, and returns what takes it back. */
function assign<T>(ref: Ref<T> | undefined, element: T): () => void {
  if (typeof ref === "function") {
    const undo = ref(element);
    return typeof undo === "function" ? undo : () => void ref(null);
  }
  if (ref) ref.current = element;
  return () => {
    if (ref) ref.current = null;
  };
}

/** Gives one element to the part's own ref and to the app's. */
export function useBothRefs<T>(own: Ref<T>, given: Ref<T> | undefined): RefCallback<T> {
  return useCallback(
    (element: T) => {
      const undo = [assign(own, element), assign(given, element)];
      return () => {
        for (const run of undo) run();
      };
    },
    [own, given],
  );
}

/**
 * For a control that changes what it is made of, such as a link that turns into a button: when the
 * old element had focus, the new one takes it.
 */
export function useKeptFocus<T extends HTMLElement>(given: Ref<T> | undefined): RefCallback<T> {
  const had = useRef(false);
  return useCallback(
    (element: T) => {
      if (had.current) element.focus({ preventScroll: true });
      const undo = assign(given, element);
      return () => {
        had.current = document.activeElement === element;
        undo();
      };
    },
    [given],
  );
}
