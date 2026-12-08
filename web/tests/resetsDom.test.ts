/**
 * Drives the Resets page's mode control in a DOM (happy-dom): Live asks first and saves only once
 * confirmed, Off saves at once, there is no dry run, and a save in flight holds the mode control
 * and Save.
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

type ResetsData = import('@/features/resets/useResetsData').ResetsData;
type ResetSettingsUpdate = import('@/services/api/resets').ResetSettingsUpdate;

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
    dailyCap: 2,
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
    files: [],
    load: async () => null,
    refreshGrants: async () => undefined,
    saveSettings,
    saveChoice: async () => undefined,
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
    expect(stale.container.querySelector('[aria-labelledby="resets-mode-label"]')).toBeNull();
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
    expect(save.disabled).toBe(true);
    await page.click(page.radio('Live'));
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
    expect(saved).toEqual([{ mode: 'off' }]);
    await act(async () => finish());
    expect(fieldset.disabled).toBe(false);
    expect(save.disabled).toBe(false);
    page.unmount();
  });
});
