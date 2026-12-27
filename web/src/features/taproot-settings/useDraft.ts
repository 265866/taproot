import { createContext, useContext, useEffect, useState } from 'react';

type Fields = object;

/**
 * What is typed over a saved value. A field that was edited keeps its text when the saved value is
 * read again, and an untouched one follows it.
 */
export interface Draft<T extends Fields> {
  form: T;
  /** What was saved when the edited fields were edited. The untouched ones are as saved now. */
  base: T;
  set: (patch: Partial<T>) => void;
  reset: () => void;
  /** A save took the form as it stands. */
  begin: () => void;
  /** It is saved. What was typed since is an edit of that, also when it is the older value. */
  settle: () => void;
  /** Nothing is known to be saved, and the form stays an edit. */
  fail: () => void;
}

interface State<T> {
  key: string;
  saved: T;
  form: T;
  base: T;
  sent: T | null;
}

const keysOf = <T extends Fields>(value: T) => Object.keys(value) as (keyof T)[];

function follow<T extends Fields>(state: State<T>, saved: T, groups: (keyof T)[][]): State<T> {
  const { form, sent } = state;
  const edited = (field: keyof T) =>
    form[field] !== state.saved[field] || (sent !== null && form[field] !== sent[field]);
  const next = { key: JSON.stringify(saved), saved, form: { ...saved }, base: { ...saved }, sent };
  for (const field of keysOf(saved)) {
    if (edited(field)) next.form[field] = form[field];
    const group = groups.find((fields) => fields.includes(field)) ?? [field];
    if (group.some(edited)) next.base[field] = state.base[field];
  }
  return next;
}

/** `groups` are fields that are one saved value together, such as a switch and its time. */
export function useDraft<T extends Fields>(saved: T, groups: (keyof T)[][] = []): Draft<T> {
  const key = JSON.stringify(saved);
  const [state, setState] = useState<State<T>>({
    key,
    saved,
    form: saved,
    base: saved,
    sent: null,
  });
  let current = state;
  if (state.key !== key) {
    current = follow(state, saved, groups);
    setState(current);
  }
  return {
    form: current.form,
    base: current.base,
    set: (patch) => setState((now) => ({ ...now, form: { ...now.form, ...patch } })),
    reset: () => setState((now) => ({ ...now, form: now.saved, base: now.saved })),
    begin: () => setState((now) => ({ ...now, sent: now.form })),
    settle: () =>
      // Without a key it is compared with the saved value again, which may read as it did before.
      setState((now) =>
        now.sent ? { ...now, key: '', saved: now.sent, base: now.sent, sent: null } : now
      ),
    fail: () => setState((now) => ({ ...now, sent: null })),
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
