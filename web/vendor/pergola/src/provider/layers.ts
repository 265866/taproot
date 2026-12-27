import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

/** A popup of the library. It knows what to do with the others, and `open` which of them is above. */
export interface OpenPopup {
  /** For Escape, when nothing is above it. */
  close: () => void;
  box: Element | null;
  /** A dialog covers all that is under it. A list covers nothing. */
  isDialog: boolean;
}

interface Layer {
  id: symbol;
  /** Null for the phone's menu, and for what an app marks as open by itself. */
  popup: OpenPopup | null;
}

/**
 * Which dialogs, menus and drawers are open, newest last. Escape, focus and what a dialog covers all follow
 * this one order. A page shortcut asks here before it acts,
 * because these are not `<dialog>` elements that a selector could find.
 */
const open: Layer[] = [];
const listeners = new Set<() => void>();

const announce = () => {
  for (const listener of [...listeners]) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether any dialog, menu, popup or drawer is open. Works outside React. */
export function isLayerOpen(): boolean {
  return open.length > 0;
}

/** The same for a part, which is drawn again when it changes. With `watch` false it stays false. */
export function useIsLayerOpen(watch = true): boolean {
  return useSyncExternalStore(
    subscribe,
    () => watch && isLayerOpen(),
    () => false,
  );
}

const cover = () => {
  if (open.some(({ popup }) => popup === null)) return "all";
  return open.some(({ popup }) => popup?.isDialog) ? "dialog" : undefined;
};

/** What of the page is covered. Only a dialog of the library leaves room for a toast, so with any other it is all. */
export const useCover = (): "all" | "dialog" | undefined =>
  useSyncExternalStore(subscribe, cover, () => undefined);

/** The popups that are open, newest last. */
export const openPopups = (): OpenPopup[] => open.flatMap(({ popup }) => popup ?? []);

/** The popup that is above everything, or null when that is no popup, or there is none. */
export const topPopup = (): OpenPopup | null => open[open.length - 1]?.popup ?? null;

/** Marks a layer as open until the returned function is called. */
export const openLayer = (id: symbol = Symbol("layer")): (() => void) => enter(id, null);

export const openPopup = (popup: OpenPopup): (() => void) => enter(Symbol("popup"), popup);

function enter(id: symbol, popup: OpenPopup | null): () => void {
  const layer = { id, popup };
  open.push(layer);
  announce();
  return () => {
    const index = open.lastIndexOf(layer);
    if (index === -1) return;
    open.splice(index, 1);
    announce();
  };
}

/**
 * Registers a layer while `isOpen` is true. `isTop()` says whether it is the newest one, which is
 * the only one Escape should close.
 *
 * Call it for each dialog that is not the library's, a `<dialog>` too. Shortcuts then rest while it is open, and toasts
 * wait until it closes. The library does not look for such dialogs by itself.
 */
export function useLayer(isOpen: boolean): { isTop: () => boolean } {
  const layer = useRef<{ id: symbol; isTop: () => boolean } | null>(null);
  if (layer.current === null) {
    const id = Symbol("layer");
    layer.current = { id, isTop: () => open[open.length - 1]?.id === id };
  }
  const { id, isTop } = layer.current;
  // A layout effect, so that layers which open together are in the order in which they take focus.
  useLayoutEffect(() => (isOpen ? openLayer(id) : undefined), [isOpen, id]);
  return { isTop };
}
