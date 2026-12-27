/** The wheel over the provider filter's line, in every unit a browser counts in. */
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { ProviderFilter } = await import('@/features/accounts/components/ProviderFilter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

/** Room for 400 px of a line that is 900 px long, 100 px along. */
const WIDTH = 400;
const LENGTH = 900;
let line: HTMLElement;
let unmount = () => {};

beforeEach(() => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      createElement(ProviderFilter, {
        types: ['all', 'claude'],
        counts: { all: 2, claude: 2 },
        active: 'all',
        onChange: () => {},
      })
    )
  );
  line = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
  let left = 100;
  Object.defineProperties(line, {
    clientWidth: { value: WIDTH },
    scrollWidth: { value: LENGTH },
    scrollLeft: {
      get: () => left,
      set: (to: number) => {
        left = Math.max(0, Math.min(LENGTH - WIDTH, to));
      },
    },
  });
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
});
afterEach(() => unmount());

/** Turns the wheel over the first choice; says whether the page was kept from scrolling. */
function turn(init: WheelEventInit, handled = false) {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  // happy-dom's wheel event knows no modifier keys.
  Object.defineProperty(event, 'ctrlKey', { value: init.ctrlKey ?? false });
  const before = (e: Event) => e.preventDefault();
  if (handled) document.addEventListener('wheel', before, { capture: true, passive: false });
  line.firstElementChild!.dispatchEvent(event);
  document.removeEventListener('wheel', before, { capture: true });
  return event.defaultPrevented;
}

describe('the wheel over the provider filter', () => {
  test('moves the line by pixels, lines and pages', () => {
    expect(turn({ deltaY: 80 })).toBe(true);
    expect(line.scrollLeft).toBe(180);
    expect(turn({ deltaY: 2, deltaMode: 1 })).toBe(true);
    expect(line.scrollLeft).toBe(212);
    expect(turn({ deltaY: -1, deltaMode: 1 })).toBe(true);
    expect(line.scrollLeft).toBe(196);
    expect(turn({ deltaY: 1, deltaMode: 2 })).toBe(true);
    expect(line.scrollLeft).toBe(LENGTH - WIDTH);
  });

  test('at its end every unit moves the page', () => {
    line.scrollLeft = LENGTH;
    for (const deltaMode of [0, 1, 2]) expect(turn({ deltaY: 3, deltaMode })).toBe(false);
    expect(line.scrollLeft).toBe(LENGTH - WIDTH);
  });

  test('leaves an event alone that something else has handled', () => {
    for (const deltaMode of [0, 1, 2]) turn({ deltaY: 80, deltaMode }, true);
    expect(line.scrollLeft).toBe(100);
  });

  test('leaves zooming and sideways turns to the browser', () => {
    for (const deltaMode of [0, 1, 2]) {
      expect(turn({ deltaY: 80, deltaMode, ctrlKey: true })).toBe(false);
      expect(turn({ deltaX: 120, deltaY: 20, deltaMode })).toBe(false);
    }
    expect(line.scrollLeft).toBe(100);
  });
});
