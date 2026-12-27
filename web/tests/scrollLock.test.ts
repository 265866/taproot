import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { lockScroll, unlockScroll } from '@/features/taproot-logs/appLogs/scrollLock';

describe('the scroll lock of the full-screen log', () => {
  let scrolls: number[] = [];
  let classes: Set<string>;
  const saved = { document: globalThis.document, window: globalThis.window };
  const page = (scrollY: number, scrollbar = 0) => {
    classes = new Set();
    Object.assign(globalThis, {
      document: {
        documentElement: {
          clientWidth: 1000 - scrollbar,
          classList: {
            add: (...names: string[]) => names.forEach((name) => classes.add(name)),
            remove: (...names: string[]) => names.forEach((name) => classes.delete(name)),
            toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
          },
        },
      },
      window: {
        innerWidth: 1000,
        scrollY,
        scrollTo: ({ top }: { top: number }) => scrolls.push(top),
      },
    });
  };
  /** The page shrinks behind what covers it, and the browser moves it up. */
  const shrink = () => Object.assign(window, { scrollY: 0 });

  beforeEach(() => {
    scrolls = [];
    page(150);
  });
  afterEach(() => {
    Object.assign(globalThis, saved);
  });

  test('holds the window with a class on <html> until the last unlock', () => {
    lockScroll();
    lockScroll();
    unlockScroll();
    expect([...classes]).toEqual(['log-fullscreen']);
    unlockScroll();
    expect([...classes]).toEqual([]);
    // The page never moved, so nothing moves it back.
    expect(scrolls).toEqual([]);
  });

  test('keeps the room of a scrollbar only when there is one', () => {
    page(150, 8);
    lockScroll();
    expect([...classes].sort()).toEqual(['log-fullscreen', 'log-fullscreen-gutter']);
    unlockScroll();
    expect([...classes]).toEqual([]);
  });

  test('the last unlock puts back a page that moved while it was locked', () => {
    lockScroll();
    lockScroll();
    shrink();
    unlockScroll();
    expect(scrolls).toEqual([]);
    unlockScroll();
    expect(scrolls).toEqual([150]);
  });

  test('an unlock that asks not to restore wins over a later nested unlock, once', () => {
    // The effect and the button may each hold it: the page that leaves releases the first of them.
    lockScroll();
    lockScroll();
    shrink();
    unlockScroll({ restore: false });
    unlockScroll();
    expect(scrolls).toEqual([]);

    page(150);
    lockScroll();
    shrink();
    unlockScroll();
    expect(scrolls).toEqual([150]);
  });
});
