/**
 * The Accounts controls in a DOM: the Projection panel stays open while its choices change, a
 * phone's View dialog holds the rest, and a searched address is hidden once the field is left.
 */
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { join } from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

// The live quota card checks its class names as it loads, and bun reads a stylesheet as text.
mock.module(
  join(import.meta.dir, '../src/features/taproot-quota/live/components/QuotaBody.module.scss'),
  () => ({ default: new Proxy({}, { get: (_, key) => String(key) }) })
);
GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { default: i18n } = await import('@/i18n');
const { usePrivacyStore } = await import('@/stores/usePrivacyStore');
const { ViewControls } = await import('@/features/accounts/components/ViewControls');
const { AccountControls } = await import('@/features/accounts/components/AccountControls');
const { Ledger } = await import('@/features/taproot-quota/components/Ledger');
const { defaultRange } = await import('@/features/taproot-quota/model/range');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(async () => {
  await i18n.changeLanguage('en');
});
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

let unmount = () => {};
afterEach(() => {
  unmount();
  usePrivacyStore.setState({ showEmails: false });
});

const mount = (element: ReturnType<typeof createElement>) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(element));
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return host;
};
const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());
const byText = (selector: string, text: string) =>
  [...document.querySelectorAll(selector)].find((el) => el.textContent === text);

const CLOCK = Date.parse('2026-11-10T12:00:00Z');

function Controls({ phone, providers = false }: { phone: boolean; providers?: boolean }) {
  const [burnHours, setBurnHours] = useState<1 | 3 | 6>(3);
  const [future, setFuture] = useState<'same' | 'heavy' | 'light' | 'none'>('same');
  const [range, setRange] = useState(() => defaultRange(CLOCK));
  const [active, setActive] = useState('all');
  return createElement(ViewControls, {
    phone,
    metricBeside: true,
    view: 'remaining',
    burnHours,
    future,
    range,
    clock: CLOCK,
    onViewChange: () => {},
    onBurnHoursChange: setBurnHours,
    onFutureChange: setFuture,
    onRangeChange: setRange,
    providers: providers
      ? { types: ['all', 'claude'], counts: { all: 6, claude: 3 }, active }
      : null,
    onProviderChange: setActive,
  });
}

describe('the desktop controls', () => {
  test('the Projection panel stays open while both of its choices change', () => {
    const host = mount(createElement(Controls, { phone: false }));
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
    click(trigger);
    const panel = () => host.querySelector('[role="dialog"]');
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
    click(byText('[role="radio"]', '6h'));
    click(byText('[role="radio"]', 'No more usage'));
    expect(panel()).not.toBeNull();
    expect(trigger.textContent).toContain('6h burn · no more usage');
    act(() => {
      panel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test('Today waits until the dates move, and keeps its focus when pressed', () => {
    mount(createElement(Controls, { phone: false }));
    const today = byText('button', 'Today') as HTMLButtonElement;
    expect(today.getAttribute('aria-disabled')).toBe('true');
    click(document.querySelector('[aria-label="Previous week"]'));
    expect(today.getAttribute('aria-disabled')).toBeNull();
    today.focus();
    click(today);
    expect(today.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(today);
  });

  test('each provider shows its count', () => {
    const host = mount(createElement(Controls, { phone: false, providers: true }));
    const group = host.querySelector('[role="radiogroup"][aria-label="Provider"]')!;
    expect([...group.children].map((el) => el.textContent)).toEqual(['All 6', 'Claude 3']);
    click(group.children[1]);
    expect(group.children[1].getAttribute('aria-checked')).toBe('true');
  });
});

describe('the phone View dialog', () => {
  test('its choices apply at once and its button sums them up', async () => {
    const host = mount(createElement(Controls, { phone: true }));
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
    click(trigger);
    click(byText('[role="dialog"] [role="radio"]', '1h'));
    click(byText('[role="dialog"] [role="radio"]', 'Heavy (1.5×)'));
    expect(trigger.getAttribute('aria-label')).toBe('View: 1h burn, heavy use');
    // It leaves once its closing animation has ended.
    await act(async () => (byText('[role="dialog"] button', 'Done') as HTMLElement).click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the ledger search', () => {
  function Search() {
    const [query, setQuery] = useState('');
    return createElement(Ledger, {
      groups: [],
      fileByIndex: new Map(),
      showEmails: false,
      resolvedTheme: 'dark',
      liveByAuthIndex: new Map(),
      query,
      onQueryChange: setQuery,
    });
  }
  const field = () => document.querySelector<HTMLInputElement>('input[type="search"]');
  const type = (text: string) =>
    act(() => {
      const input = field()!;
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  test('a searched address is masked once the field is left, and clearing it brings the field back', () => {
    const host = mount(createElement(Search));
    type('alice@example.com');
    expect(field()!.value).toBe('alice@example.com');
    act(() => field()!.blur());
    expect(field()).toBeNull();
    expect(host.innerHTML).not.toContain('alice');
    click(host.querySelector('[role="group"] button'));
    expect(document.activeElement).toBe(field());
    expect(field()!.value).toBe('');
  });

  test('moving to the clear button inside the field is not leaving it', () => {
    mount(createElement(Search));
    type('alice@example.com');
    const clear = document.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!;
    act(() => clear.focus());
    expect(field()!.value).toBe('alice@example.com');
    click(clear);
    expect(field()!.value).toBe('');
    expect(document.activeElement).toBe(field());
  });
});

describe("a row's Enable switch", () => {
  test('a press beside it, in its own room, works it, and one press counts once', () => {
    const asked: boolean[] = [];
    const host = mount(
      createElement(AccountControls, {
        health: 'healthy',
        name: 'an account',
        statusMessage: '',
        statusData: null,
        enabled: true,
        toggleDisabled: false,
        onToggle: (enabled) => asked.push(enabled),
        onManage: () => {},
      })
    );
    const toggle = host.querySelector('[role="switch"]')!;
    click(toggle.closest('label'));
    expect(asked).toEqual([false]);
    click(toggle);
    expect(asked).toEqual([false, false]);
  });
});

describe("the Projection panel's place", () => {
  test('moves left by what the window lacks, also when the window changes', () => {
    const host = mount(createElement(Controls, { phone: false }));
    click(host.querySelector('button[aria-haspopup="dialog"]'));
    const panel = host.querySelector<HTMLElement>('[role="dialog"]')!;
    panel.getBoundingClientRect = () => ({ right: 962 }) as DOMRect;
    const width = (px: number) => {
      Object.defineProperty(document.documentElement, 'clientWidth', {
        value: px,
        configurable: true,
      });
      act(() => window.dispatchEvent(new Event('resize')));
    };
    width(950);
    expect(panel.style.left).toBe('-28px');
    width(1200);
    expect(panel.style.left).toBe('0px');
  });
});
