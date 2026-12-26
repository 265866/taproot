const LOCKED = 'modal-open';
const HAD_SCROLLBAR = 'modal-open-gutter';

let locks = 0;
let lockedAt = 0;
// Set by an unlock that asked not to restore, so the last unlock of a nested set skips it too.
let skipRestore = false;

/**
 * Stops the page behind a sheet or modal from scrolling, and keeps the room its scrollbar took. The
 * window scrolls, so this is a class on <html>; Pergola's dialogs lock it through its style instead,
 * and either may be released first.
 */
export function lockScroll(): void {
  if (typeof document === 'undefined') return;
  locks += 1;
  if (locks > 1) return;
  const html = document.documentElement;
  lockedAt = window.scrollY;
  html.classList.toggle(HAD_SCROLLBAR, window.innerWidth > html.clientWidth);
  html.classList.add(LOCKED);
}

/**
 * The page goes back to where it was locked, which it leaves when it shrinks behind what covers it.
 * Pass `restore: false` when the page that locked is gone, so the next page keeps its own scroll.
 */
export function unlockScroll({ restore = true }: { restore?: boolean } = {}): void {
  if (typeof document === 'undefined') return;
  if (!restore) skipRestore = true;
  locks = Math.max(0, locks - 1);
  if (locks > 0) return;
  document.documentElement.classList.remove(LOCKED, HAD_SCROLLBAR);
  if (!skipRestore && window.scrollY !== lockedAt) {
    window.scrollTo({ top: lockedAt, left: 0, behavior: 'auto' });
  }
  skipRestore = false;
}

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');
