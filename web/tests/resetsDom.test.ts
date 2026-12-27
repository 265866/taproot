/**
 * Drives the Resets page's mode control in a DOM (happy-dom): Live asks first and saves only once
 * confirmed, Off saves at once, there is no dry run, and a save in flight holds the mode control
 * and Save. A reset row saves the picked choice as the user's own, and it links to Accounts to
 * use the reset by hand.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { en } = await import('@/i18n/resources');
const { ClaudeResetsTab } = await import('@/features/resets/components/ClaudeResetsTab');
const { normalizeResetsOverview } = await import('@/services/api/resets');
const { useNotificationStore } = await import('@/stores');
const { MemoryRouter } = await import('react-router-dom');

type ResetsData = import('@/features/resets/useResetsData').ResetsData;
type ResetSettingsUpdate = import('@/services/api/resets').ResetSettingsUpdate;
type ResetChoiceUpdate = import('@/services/api/resets').ResetChoiceUpdate;

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  act(() => useNotificationStore.getState().hideConfirmation());
});
afterAll(async () => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  await GlobalRegistrator.unregister();
});

const offOverview = normalizeResetsOverview({
  settings: {
    mode: 'off',
    backstop: true,
    marginMinutes: 10,
    leadMinutes: 30,
    minRefill: 0.25,
  },
  plan: { state: 'idle', line: 'Every account has quota.', candidate: null },
  providers: [{ provider: 'claude', burnPerHour: null, accounts: [] }],
  history: [],
});
const overview = offOverview;
const liveOverview = {
  ...offOverview,
  settings: { ...offOverview.settings, mode: 'live' as const },
};

function mount(
  saveSettings: (update: ResetSettingsUpdate) => Promise<unknown>,
  shown: typeof overview = overview
) {
  const data = {
    load: async () => null,
    refreshGrants: async () => undefined,
    saveSettings,
    saveChoices: async () => undefined,
  } as unknown as ResetsData;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      createElement(ClaudeResetsTab, { overview: shown, provider: shown.providers[0], data })
    )
  );
  const radio = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
      (button) => button.textContent === name
    )!;
  return {
    container,
    radio,
    click: async (element: HTMLElement) => {
      await act(async () => element.click());
    },
    unmount: () => act(() => root.unmount()),
  };
}

describe('the mode control', () => {
  test('Live asks first and sends nothing until confirmed', async () => {
    const saved: ResetSettingsUpdate[] = [];
    const page = mount(async (update) => {
      saved.push(update);
      return overview.settings;
    });
    await page.click(page.radio('Live'));
    const { confirmation } = useNotificationStore.getState();
    expect(confirmation.isOpen).toBe(true);
    expect(confirmation.options?.message).toBe(en.resets.live_confirm);
    expect(saved).toEqual([]);
    await act(async () => {
      await confirmation.options?.onConfirm();
    });
    expect(saved).toEqual([{ mode: 'live' }]);
    page.unmount();
  });

  test('the question goes with the page, and nothing is saved', async () => {
    const saved: ResetSettingsUpdate[] = [];
    const page = mount(async (update) => {
      saved.push(update);
      return overview.settings;
    });
    await page.click(page.radio('Live'));
    page.unmount();
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
    expect(saved).toEqual([]);
  });

  test('declining Live sends nothing', async () => {
    const saved: ResetSettingsUpdate[] = [];
    const page = mount(async (update) => {
      saved.push(update);
      return overview.settings;
    });
    await page.click(page.radio('Live'));
    act(() => {
      useNotificationStore.getState().confirmation.options?.onCancel?.();
      useNotificationStore.getState().hideConfirmation();
    });
    expect(saved).toEqual([]);
    page.unmount();
  });

  test('Off saves at once, without asking', async () => {
    const saved: ResetSettingsUpdate[] = [];
    const page = mount(async (update) => {
      saved.push(update);
      return offOverview.settings;
    }, liveOverview);
    await page.click(page.radio('Off'));
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
    expect(saved).toEqual([{ mode: 'off' }]);
    page.unmount();
  });

  test('offers only Off and Live, and reads an old dry_run mode as unknown', async () => {
    const page = mount(async () => overview.settings);
    const radios = [...page.container.querySelectorAll('[role="radio"]')].map((r) => r.textContent);
    expect(radios.slice(0, 2)).toEqual(['Off', 'Live']);
    expect(radios).not.toContain('Dry run');
    page.unmount();
    const old = normalizeResetsOverview({
      settings: { mode: 'dry_run' },
      providers: [{ provider: 'claude' }],
    });
    const stale = mount(async () => old.settings, old);
    expect(stale.container.querySelector('[role="radiogroup"]')).toBeNull();
    expect(stale.container.textContent).toContain(en.resets.mode_unknown);
    stale.unmount();
  });

  test('a save in flight holds the mode control and the Advanced Save', async () => {
    let finish: () => void = () => undefined;
    const saved: ResetSettingsUpdate[] = [];
    const page = mount(
      (update) =>
        new Promise((resolve) => {
          saved.push(update);
          finish = () => resolve(offOverview.settings);
        }),
      liveOverview
    );
    await page.click(page.radio('Off'));
    const fieldset = page.radio('Live').closest('fieldset')!;
    const save = [...page.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Save'
    )!;
    expect(fieldset.disabled).toBe(true);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    await page.click(save);
    await page.click(page.radio('Live'));
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
    expect(saved).toEqual([{ mode: 'off' }]);
    await act(async () => finish());
    expect(fieldset.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBeNull();
    page.unmount();
  });
});

describe('a reset row', () => {
  const withGrant = (choice: { mode: string; until: string | null; default: boolean }) =>
    normalizeResetsOverview({
      settings: { mode: 'live', backstop: true },
      plan: { state: 'idle', line: '', candidate: null },
      providers: [
        {
          provider: 'claude',
          accounts: [
            {
              authIndex: 'a1',
              label: 'alice@example.com',
              grants: [
                {
                  id: 'full-reset-2611',
                  label: 'One full limit reset',
                  kind: 'full',
                  automatable: true,
                  resetsLeft: 1,
                  endsAt: '2099-01-01T00:00:00Z',
                  next: true,
                  refill: 0.5,
                  choice,
                },
              ],
            },
          ],
        },
      ],
      history: [],
    });

  function mountRow(shown: ReturnType<typeof withGrant>) {
    const sent: ResetChoiceUpdate[] = [];
    const data = {
      load: async () => null,
      refreshGrants: async () => undefined,
      saveSettings: async () => shown.settings,
      saveChoices: async (updates: ResetChoiceUpdate[]) => {
        sent.push(...updates);
      },
    } as unknown as ResetsData;
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(ClaudeResetsTab, { overview: shown, provider: shown.providers[0], data })
        )
      )
    );
    const radio = (name: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('li [role="radio"]')].find(
        (button) => button.textContent === name
      )!;
    return { container, radio, sent, unmount: () => act(() => root.unmount()) };
  }

  test("a pick saves the mode as the user's own choice", async () => {
    const onDefault = mountRow(withGrant({ mode: 'use_when_out', until: null, default: true }));
    await act(async () => onDefault.radio('Hold').click());
    expect(onDefault.sent).toEqual([
      { authIndex: 'a1', grantId: 'full-reset-2611', mode: 'hold', until: null },
    ]);
    onDefault.unmount();

    // Use when out picked by hand, even on a kind that defaults to it, is saved.
    const held = mountRow(withGrant({ mode: 'hold', until: null, default: false }));
    await act(async () => held.radio('Use when out').click());
    expect(held.sent).toEqual([
      { authIndex: 'a1', grantId: 'full-reset-2611', mode: 'use_when_out', until: null },
    ]);
    held.unmount();
  });

  test('links to the account in Accounts instead of redeeming here', () => {
    const row = mountRow(withGrant({ mode: 'use_when_out', until: null, default: true }));
    const link = row.container.querySelector<HTMLAnchorElement>('li a')!;
    expect(link.textContent).toContain('Use now in Accounts');
    expect(link.getAttribute('href')).toBe('/accounts?provider=claude&manage=a1');
    expect(row.container.textContent).not.toContain('Redeem');
    row.unmount();
  });
});
