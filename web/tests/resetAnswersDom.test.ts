/** What Resets makes of the server's answers, which internal/taproot/resets/api.go sends. */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { ResetChoiceUpdate, ResetSettingsUpdate } from '@/services/api/resets';

const { act, button, field, press, toasts, type } = page;
const { createElement, Fragment } = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { ClaudeResetsTab } = await import('@/features/resets/components/ClaudeResetsTab');
const { useResetsData } = await import('@/features/resets/useResetsData');
const { normalizeResetChoice, normalizeResetSettings, normalizeResetsOverview } =
  await import('@/services/api/resets');
const { useAuthStore } = await import('@/stores');
type ResetsApi = NonNullable<Parameters<typeof useResetsData>[0]>;

let unmount = () => {};
beforeAll(page.setup);
afterEach(async () => {
  await act(async () => unmount());
  await page.close();
});
afterAll(page.dispose);

const OFF = { mode: 'off', backstop: true, marginMinutes: 90, leadMinutes: 30, minRefill: 0.25 };
const overview = {
  settings: OFF,
  plan: { state: 'off', line: '', candidate: null },
  providers: [
    {
      provider: 'claude',
      accounts: [
        {
          authIndex: 'a1',
          label: 'one',
          email: 'one@example.com',
          grants: [
            {
              id: 'g1',
              kind: 'weekly',
              automatable: true,
              resetsLeft: 1,
              choice: { mode: 'use_when_out', until: null, default: true },
            },
          ],
        },
      ],
    },
  ],
  history: [],
  at: '2026-11-10T12:00:00Z',
};

/** The Claude tab over an API in memory. `put` answers what the page sends, as raw JSON. */
async function open(put: (update: object) => unknown) {
  useAuthStore.setState({ connectionStatus: 'connected' });
  let server: object = overview;
  const sent: object[] = [];
  const send = async (update: object) => {
    sent.push(update);
    return put(update);
  };
  const api = {
    resets: async () => normalizeResetsOverview(server),
    refreshResets: async () => normalizeResetsOverview(await send({ refresh: true })),
    putResetSettings: async (update: ResetSettingsUpdate) =>
      normalizeResetSettings(await send(update)),
    putResetChoice: async (update: ResetChoiceUpdate) =>
      normalizeResetChoice(((await send(update)) as { choice?: unknown } | null)?.choice),
  } as ResetsApi;
  const Tab = () => {
    const data = useResetsData(api);
    return data.data
      ? createElement(ClaudeResetsTab, {
          overview: data.data,
          provider: data.data.providers[0],
          data,
          forecast: null,
        })
      : null;
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  unmount = () => {
    root.unmount();
    host.remove();
    unmount = () => {};
  };
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(Fragment, null, createElement(Tab), createElement(AppNotices))
      )
    )
  );
  await page.settle();
  return { sent, set: (settings: object) => (server = { ...overview, settings }) };
}
const mode = () =>
  [...document.querySelectorAll('[role="radio"][aria-checked="true"]')].map((el) => el.textContent);
const confirmLive = async () => {
  await press(page.find('[role="radio"]', 'Live'));
  const [, last] = [...page.top().querySelectorAll<HTMLElement>('button')].reverse();
  const go = [...page.top().querySelectorAll<HTMLElement>('button')].find((b) =>
    /live|turn on|use/i.test(b.textContent ?? '')
  );
  await press(go ?? last);
};

const REFUSED: [string, unknown][] = [
  ['an empty body', ''],
  ['an empty object', {}],
  ['the old settings', { settings: OFF }],
];

describe('turning automatic resets on', () => {
  for (const [what, body] of REFUSED) {
    test(`with ${what}, is not called done, and Off stays`, async () => {
      const { sent } = await open(() => body);
      await confirmLive();
      expect(sent).toEqual([{ mode: 'live' }]);
      expect(toasts()).toContain('did not confirm');
      expect(toasts()).not.toContain('are live');
      expect(mode()).toContain('Off');
    });
  }
  test("with the server's own answer, is done", async () => {
    const page = await open(() => {
      page.set({ ...OFF, mode: 'live' });
      return { settings: { ...OFF, mode: 'live' } };
    });
    await confirmLive();
    expect(toasts()).toContain('are live');
    expect(mode()).toContain('Live');
  });
});

describe('the backstop and the other settings', () => {
  for (const [what, body] of [
    ...REFUSED.slice(0, 2),
    ['a different value', { settings: { ...OFF, backstop: true } }] as [string, unknown],
  ]) {
    test(`with ${what}, the switch goes back and says why`, async () => {
      await open(() => body);
      await press(document.querySelector<HTMLElement>('[role="switch"]')!);
      expect(toasts()).toContain('did not confirm');
      expect(document.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true');
    });
  }

  test('a margin that did not arrive keeps what was typed', async () => {
    await open(() => ({ settings: OFF }));
    await type(field(/margin|before/i), '94');
    await press(button(/^Save/));
    expect(document.body.textContent).toContain('did not confirm');
    expect(field(/margin|before/i).value).toBe('94');
  });

  test('what is typed during a save stays, and only that is unsaved', async () => {
    let release = (_: unknown) => {};
    const { sent, set } = await open(() => new Promise((resolve) => (release = resolve)));
    await type(field(/margin|before/i), '94');
    await press(button(/^Save/));
    await type(field(/margin|before/i), '97');
    set({ ...OFF, marginMinutes: 94 });
    await act(async () => release({ settings: { ...OFF, marginMinutes: 94 } }));
    await page.settle();
    expect(field(/margin|before/i).value).toBe('97');
    await press(button(/^Save/));
    expect(sent).toEqual([{ marginMinutes: 94 }, { marginMinutes: 97 }]);
  });

  test('a share of a week that no binary number holds exactly is still confirmed', async () => {
    const { set } = await open((update) => {
      const settings = { ...OFF, ...update };
      set(settings);
      return { settings };
    });
    await type(field(/refill/i), '29');
    await press(button(/^Save/));
    expect(document.body.textContent).not.toContain('did not confirm');
  });
});

describe("a reset's choice", () => {
  const hold = () => press(page.find('[role="radio"]', 'Hold'));
  for (const [what, body] of [
    ['an empty body', ''],
    ['the other choice', { choice: { mode: 'use_when_out', until: null, default: false } }],
    ['the default', { choice: { mode: 'hold', until: null, default: true } }],
  ] as [string, unknown][]) {
    test(`with ${what}, is not taken as saved`, async () => {
      await open(() => body);
      await hold();
      expect(toasts()).toContain('did not confirm');
    });
  }
  test("with the server's own answer, is saved", async () => {
    await open(() => ({ choice: { mode: 'hold', until: null, default: false } }));
    await hold();
    expect(toasts()).not.toContain('did not confirm');
  });
});
