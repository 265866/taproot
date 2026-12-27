/**
 * Works the option controls of Accounts and Usage in a DOM (happy-dom): the phone's View dialog (it
 * holds the keyboard, closes on Escape, Done or a press outside, and gives focus back), Usage's Group
 * by menu, and the Projection panel with its list of choices. The dialog leaves history alone, so the
 * system's back gesture leaves the page as with every other dialog.
 */
import { afterAll, afterEach, describe, expect, jest, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement, useEffect, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { ViewControls } = await import('@/features/accounts/components/ViewControls');
const { defaultRange } = await import('@/features/taproot-quota/model/range');
const { ChoiceButton } = await import('@/features/taproot-usage/components/ChoiceButton');
const { useUsageParams } = await import('@/features/taproot-usage/hooks/useUsageParams');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

let unmount = () => {};
afterEach(() => unmount());

const mount = (element: ReturnType<typeof createElement>) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(withApp(element)));
  unmount = () => {
    act(() => root.unmount());
    host.remove();
    unmount = () => {};
  };
  return host;
};

const key = (name: string, shiftKey = false) =>
  // Closing ends once the dialog has gone, which is a moment later.
  act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true })
    );
  });
const click = (el: Element | null | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const byText = (selector: string, text: string) =>
  [...document.querySelectorAll(selector)].find((el) => el.textContent === text);

const CLOCK = Date.parse('2026-11-10T12:00:00Z');

function View({ phone = true, metricBeside = true }: { phone?: boolean; metricBeside?: boolean }) {
  const [burnHours, setBurnHours] = useState<1 | 3 | 6>(3);
  const [future, setFuture] = useState<'same' | 'heavy' | 'light' | 'none'>('same');
  return createElement(ViewControls, {
    phone,
    metricBeside,
    view: 'remaining',
    burnHours,
    future,
    range: defaultRange(CLOCK),
    clock: CLOCK,
    onViewChange: () => {},
    onBurnHoursChange: setBurnHours,
    onFutureChange: setFuture,
    onRangeChange: () => {},
    providers: null,
    onProviderChange: () => {},
  });
}
const opener = () => document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe("the phone's View dialog", () => {
  test('opens with a name and with focus inside', async () => {
    mount(createElement(View));
    expect(opener().getAttribute('aria-expanded')).toBe('false');
    opener().focus();
    await click(opener());
    expect(opener().getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(dialog()!.getAttribute('aria-labelledby')!)!.textContent).toBe(
      'View'
    );
    expect(dialog()!.contains(document.activeElement)).toBe(true);
  });

  test('Tab stays inside it at both ends', async () => {
    mount(createElement(View));
    await click(opener());
    // A browser moves focus itself, except where the dialog takes the key to go round.
    const stops = [
      ...dialog()!.querySelectorAll<HTMLElement>('button:not([tabindex="-1"]):not([disabled])'),
    ];
    expect(stops.length).toBeGreaterThan(4);
    stops.at(-1)!.focus();
    await key('Tab');
    expect(document.activeElement === stops[0]).toBe(true);
    await key('Tab', true);
    expect(document.activeElement === stops.at(-1)).toBe(true);
  });

  const closers: [string, () => Promise<unknown>][] = [
    ['Escape', () => key('Escape')],
    ['Done', () => click(byText('[role="dialog"] button', 'Done'))],
    [
      'a press outside',
      async () => {
        const outside = dialog()!.parentElement!;
        await act(async () => {
          outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        });
        await click(outside);
      },
    ],
  ];

  test('Escape, Done and a press outside close it, and focus returns to its button', async () => {
    mount(createElement(View));
    for (const [name, close] of closers) {
      opener().focus();
      await click(opener());
      expect({ name, open: dialog() !== null }).toEqual({ name, open: true });
      await close();
      expect({ name, open: dialog() !== null }).toEqual({ name, open: false });
      expect(document.activeElement === opener()).toBe(true);
      expect(opener().getAttribute('aria-expanded')).toBe('false');
    }
  });

  test('where the metric fits beside View, it holds the burn rate, future usage and dates', async () => {
    mount(createElement(View));
    await click(opener());
    const text = dialog()!.textContent;
    for (const group of ['Burn rate over', 'Future usage', 'Dates']) expect(text).toContain(group);
    expect(text).not.toContain('Chart shows');
    // The sidebar switch is the only Show emails control.
    expect(text).not.toContain('Show emails');
  });

  test('at 320 px the metric moves into it', async () => {
    const host = mount(createElement(View, { metricBeside: false }));
    expect(host.querySelector('[role="radiogroup"]')).toBeNull();
    await click(opener());
    expect(dialog()!.textContent).toContain('Chart shows');
    expect(dialog()!.textContent).not.toContain('Show emails');
  });

  test('opening and closing it adds no history entry and no popstate listener', async () => {
    window.history.replaceState({ idx: 0 }, '', '/#/accounts');
    const { length, state } = window.history;
    mount(createElement(View));
    const addListener = jest.spyOn(window, 'addEventListener');
    const moves = (['pushState', 'replaceState', 'back'] as const).map((name) =>
      jest.spyOn(window.history, name)
    );
    try {
      for (const [, close] of closers) {
        await click(opener());
        expect(window.history.length).toBe(length);
        await close();
      }
      expect(addListener.mock.calls.filter(([type]) => type === 'popstate')).toHaveLength(0);
      for (const move of moves) expect(move).not.toHaveBeenCalled();
      expect(window.history.length).toBe(length);
      expect(window.history.state).toEqual(state);
    } finally {
      addListener.mockRestore();
      for (const move of moves) move.mockRestore();
    }
  });

  test('a dialog that goes while it is open, as when back leaves its page, frees the page', async () => {
    mount(createElement(View));
    const free = document.documentElement.outerHTML.match(/^<html[^>]*>/)![0];
    await click(opener());
    expect(document.documentElement.outerHTML.match(/^<html[^>]*>/)![0]).not.toBe(free);
    unmount();
    expect(document.documentElement.outerHTML.match(/^<html[^>]*>/)![0]).toBe(free);
    expect(dialog()).toBeNull();
  });

  test('it does not reopen after the phone turns away and back', async () => {
    const control = { setPhone: (_phone: boolean) => {} };
    function Turning() {
      const [phone, set] = useState(true);
      useEffect(() => {
        control.setPhone = set;
      }, [set]);
      return createElement(View, { phone });
    }
    mount(createElement(Turning));
    await click(opener());
    expect(dialog()).not.toBeNull();
    await act(async () => control.setPhone(false));
    await act(async () => control.setPhone(true));
    expect(opener().getAttribute('aria-expanded')).toBe('false');
    expect(dialog()).toBeNull();
  });
});

describe("Usage's Group by menu", () => {
  function Group() {
    const [value, onChange] = useState('model');
    return createElement(ChoiceButton<string>, {
      label: 'Group by',
      heading: 'Group by',
      value,
      onChange,
      options: ['model', 'account', 'provider'].map((v) => ({ value: v, label: v })),
    });
  }
  const trigger = () => document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
  const menu = () => document.querySelector('[role="menu"]');

  test('marks the chosen one, a choice closes it, and focus returns', async () => {
    mount(createElement(Group));
    expect(trigger().getAttribute('aria-label')).toBe('Group by: model');
    await click(trigger());
    const items = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    items[0].focus();
    await key('ArrowDown');
    expect(document.activeElement?.textContent).toBe('account');
    await click(document.activeElement);
    expect(menu()).toBeNull();
    expect(document.activeElement === trigger()).toBe(true);
    expect(trigger().getAttribute('aria-label')).toBe('Group by: account');
  });

  test('Escape closes it without choosing', async () => {
    mount(createElement(Group));
    await click(trigger());
    await key('Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement === trigger()).toBe(true);
    expect(trigger().getAttribute('aria-label')).toBe('Group by: model');
  });
});

describe('the Projection panel and its list', () => {
  test('opens on the chosen burn rate; arrows choose in the list; Escape returns focus', async () => {
    mount(createElement(View, { phone: false }));
    await click(opener());
    expect(dialog()!.getAttribute('aria-label')).toBe('Projection');
    expect(document.activeElement?.textContent).toBe('3h');
    const list = dialog()!.querySelectorAll('[role="radiogroup"]')[1];
    list.querySelector<HTMLElement>('[aria-checked="true"]')!.focus();
    await key('ArrowDown');
    expect(document.activeElement?.textContent).toBe('Heavy (1.5×)');
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
    expect(opener().textContent).toContain('heavy use');
    await key('Escape');
    expect(dialog()).toBeNull();
    expect(document.activeElement === opener()).toBe(true);
  });
});

describe("Usage's page state setter", () => {
  test('stays the same function as the URL changes, so memoized views skip a re-render', () => {
    const seen: unknown[] = [];
    const renders = { count: 0 };
    const control = { update: (_patch: { group: 'account' }) => {} };
    function Probe() {
      const [, set] = useUsageParams();
      useEffect(() => {
        renders.count += 1;
      });
      useEffect(() => {
        seen.push(set);
        control.update = set;
      }, [set]);
      return null;
    }
    mount(createElement(Probe));
    act(() => control.update({ group: 'account' }));
    expect(renders.count).toBeGreaterThan(1);
    expect(seen).toHaveLength(1);
  });
});
