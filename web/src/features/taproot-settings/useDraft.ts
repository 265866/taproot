import { createContext, useContext, useEffect, useState } from 'react';

type Fields = object;

/**
 * What is typed over a saved value. A field that was edited keeps its text when the saved value is
 * read again, and an untouched one follows it.
 */
export interface Draft<T extends Fields> {
  form: T;
  set: (patch: Partial<T>) => void;
  dirty: boolean;
  reset: () => void;
  /** Takes the saved value for each field that still holds what was sent. */
  settle: (sent: T) => void;
}

const pick = <T extends Fields>(draft: T, saved: T, keeps: (field: keyof T) => boolean): T => {
  const next = { ...saved };
  for (const field of Object.keys(saved) as (keyof T)[]) {
    if (keeps(field)) next[field] = draft[field];
  }
  return next;
};

export function useDraft<T extends Fields>(saved: T): Draft<T> {
  const key = JSON.stringify(saved);
  const [state, setState] = useState({ key, saved, form: saved });
  let current = state;
  if (state.key !== key) {
    current = {
      key,
      saved,
      form: pick(state.form, saved, (field) => state.form[field] !== state.saved[field]),
    };
    setState(current);
  }
  return {
    form: current.form,
    set: (patch) => setState((now) => ({ ...now, form: { ...now.form, ...patch } })),
    dirty: JSON.stringify(current.form) !== key,
    reset: () => setState((now) => ({ ...now, form: now.saved })),
    settle: (sent) =>
      setState((now) => ({
        ...now,
        form: pick(now.form, now.saved, (field) => now.form[field] !== sent[field]),
      })),
  };
}

/** Tells the page which sections have unsaved changes, so it can ask before they are left. */
export const UnsavedSections = createContext<(id: string, dirty: boolean) => void>(() => undefined);

export function useUnsavedSection(id: string, dirty: boolean) {
  const report = useContext(UnsavedSections);
  useEffect(() => {
    report(id, dirty);
    return () => report(id, false);
  }, [report, id, dirty]);
}
