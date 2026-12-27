/**
 * Settings and Pricing in a DOM (happy-dom) over a server whose answers come in any order, fail, or
 * leave something out, while somebody types and another person changes the same settings. A save
 * sends what was typed when it was pressed, over the values that were shown then, or not at all.
 */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { ReactNode } from 'react';
import type { Price, TaprootSettings, TaprootSettingsUpdate } from '@/services/api/taproot';
import { onDesktop } from './fixtures/accessDevices';
import { settings as start } from './fixtures/settings';
import { random } from './helpers/random';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { taprootApi } = await import('@/services/api/taproot');
const { configApi } = await import('@/services/api/config');
const { useNotificationStore } = await import('@/stores');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { TaprootSettingsPage } = await import('@/features/taproot-settings/TaprootSettingsPage');
const { TaprootUsagePage } = await import('@/features/taproot-usage/TaprootUsagePage');
const { createApp } = await import('./helpers/withAppRouter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const { matchMedia } = window;
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = (() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as never;
});
afterAll(async () => {
  window.matchMedia = matchMedia;
  await leaveDom();
});

interface Pending<Body> {
  kind: 'read' | 'write';
  body: Body;
  answer: (body: Body) => void;
  fail: () => void;
}

/** Answers that wait until the run lets them go. */
function queue<Body>() {
  const pending: Pending<Body>[] = [];
  return {
    pending,
    ask: (kind: 'read' | 'write', body: Body) =>
      new Promise<Body>((resolve, reject) =>
        pending.push({
          kind,
          body: structuredClone(body),
          answer: resolve,
          fail: () => reject(new TypeError('Failed to fetch')),
        })
      ),
  };
}

/** Mounts a page, hears its notices, and gives back what undoes both. */
async function mount(page: ReactNode, path: string, heard: (text: string) => void) {
  const { showNotification } = useNotificationStore.getState();
  useNotificationStore.setState({ showNotification: heard });
  const { element } = createApp({ [path.split('?')[0]]: page }, [path]);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    leave: () => {
      act(() => root.unmount());
      container.remove();
      useNotificationStore.setState({ showNotification });
    },
  };
}
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

type Field = 'dailyAt' | 'keep' | 'pollInterval';
const PART = { dailyAt: 'backups', keep: 'backups', pollInterval: 'ingest' } as const;
const CARD = { backups: 'Backup schedule', ingest: 'Quota polling' } as const;
const VALUES: Record<Field, string[]> = {
  dailyAt: ['01:00', '02:00', '03:00'],
  keep: ['7', '8', '9'],
  pollInterval: ['10m', '20m', '30m'],
};
const FIELDS = Object.keys(PART) as Field[];
const valueOf = (settings: TaprootSettings, field: Field) =>
  String((settings[PART[field]] as Record<string, unknown>)[field]);

async function runSettings(seed: number, steps = 30) {
  const { chance, pick } = random(seed);
  const broken = new Set<string>();
  const seen = { saved: 0, unclear: 0, late: 0, others: 0 };
  const rule = (holds: boolean, text: string) => void (holds || broken.add(text));
  let stored = structuredClone(start);
  const change = (update: TaprootSettingsUpdate) => {
    stored = structuredClone(stored);
    for (const [part, fields] of Object.entries(update)) {
      Object.assign(stored[part as 'backups'], fields);
    }
  };
  const { pending, ask } = queue<TaprootSettings>();
  /** What was typed in each field and has not been saved. */
  const typed = new Map<Field, string>();
  /** For each part, what was typed and what the last read said, as its save was pressed. */
  const pressed: Partial<
    Record<'backups' | 'ingest', { typed: Map<Field, string>; known: TaprootSettings }>
  > = {};
  const known: TaprootSettings[] = [];
  const whole = { backups: true, ingest: true };
  const writes = new Map<Pending<TaprootSettings>, 'backups' | 'ingest'>();
  /** Fields whose text is what was saved at some time since: no edit, once a save has ended. */
  const undone = new Set<Field>();

  const spies = [
    spyOn(taprootApi, 'me').mockResolvedValue(onDesktop),
    spyOn(taprootApi, 'requestLogStats').mockRejectedValue(new Error('not read')),
    spyOn(configApi, 'getConfig').mockResolvedValue({ requestLog: true }),
    spyOn(taprootApi, 'settings').mockImplementation(() => ask('read', stored)),
    spyOn(taprootApi, 'putSettings').mockImplementation((update) => {
      const part = Object.keys(update)[0] as 'backups' | 'ingest';
      const press = pressed[part]!;
      for (const [field, value] of Object.entries(update[part]!) as [Field, unknown][]) {
        rule(
          press.typed.get(field) === String(value),
          'a save sends what was not typed as it was pressed'
        );
        // An answer that came too late for the page may be the last one, so a few count.
        rule(
          press.known.some((read) => valueOf(read, field) === valueOf(press.check, field)),
          'a save writes over a change that its own look at the server found'
        );
      }
      change(update);
      seen.saved += 1;
      const answer = ask('write', stored);
      writes.set(pending.at(-1)!, part);
      return answer;
    }),
  ];
  const release = async (good = false) => {
    const next = good ? pending[0] : pick(pending);
    if (!next) return;
    pending.splice(pending.indexOf(next), 1);
    const outcome = good ? 'whole' : pick(['whole', 'whole', 'whole', 'part', 'lost']);
    if (next.kind === 'write') {
      const part = writes.get(next)!;
      writes.delete(next);
      whole[part] = outcome === 'whole';
      if (outcome !== 'whole') seen.unclear += 1;
    }
    if (outcome === 'part') {
      const part = pick(['backups', 'ingest', 'info', 'requestLogs'] as const);
      if (chance(0.5)) delete (next.body as Partial<TaprootSettings>)[part];
      else {
        const fields = next.body[part] as Record<string, unknown>;
        delete fields[pick(Object.keys(fields))];
      }
    }
    if (outcome === 'whole') {
      known.push(next.body);
      // It is saved, also when somebody else did that, and may be changed again.
      for (const [field, value] of typed)
        if (valueOf(next.body, field) === value) undone.add(field);
    }
    await act(async () => {
      if (outcome === 'lost') next.fail();
      else next.answer(next.body);
      await new Promise((resolve) => setImmediate(resolve));
    });
  };

  const page = await mount(createElement(TaprootSettingsPage), '/settings', (text) => {
    for (const part of ['backups', 'ingest'] as const) {
      if (text === `${CARD[part]} saved`) {
        rule(whole[part], 'an answer that left something out was a success');
        for (const [field, value] of pressed[part]!.typed) {
          if (PART[field] === part && typed.get(field) === value) typed.delete(field);
        }
      }
    }
  });
  const card = (part: 'backups' | 'ingest') =>
    page.container.querySelector<HTMLFormElement>(`form[aria-label="${CARD[part]}"]`);
  const input = (field: Field) =>
    card(PART[field])?.querySelector<HTMLInputElement>(
      { dailyAt: '[type="time"]', keep: '[inputmode="numeric"]', pollInterval: 'input' }[field]
    );

  await release(true);
  for (let i = 0; i < steps && card('backups'); i += 1) {
    const step = pick([
      'type',
      'type',
      'save',
      'save',
      'release',
      'release',
      'release',
      'other',
      'refresh',
    ]);
    if (step === 'type') {
      const field = pick(FIELDS);
      const value = pick(VALUES[field]);
      if (writes.size > 0) seen.late += 1;
      await type(input(field)!, value);
      typed.set(field, value);
      if (known.slice(-3).some((read) => valueOf(read, field) === value)) undone.add(field);
      else undone.delete(field);
    }
    if (step === 'save') {
      const part = pick(['backups', 'ingest'] as const);
      const before = pressed[part];
      const asked = pending.length;
      pressed[part] = { typed: new Map(typed), known: known.slice(-3), check: stored };
      await act(async () => card(part)!.requestSubmit());
      if (pending.length === asked) pressed[part] = before;
    }
    if (step === 'other') {
      const field = pick(FIELDS);
      const value = pick(VALUES[field]);
      seen.others += 1;
      change({ [PART[field]]: { [field]: field === 'keep' ? Number(value) : value } });
    }
    if (step === 'release') await release();
    if (step === 'refresh') await act(async () => void triggerHeaderRefresh());
  }
  for (let i = 0; i < 40 && pending.length > 0; i += 1) await release(true);
  rule(card('backups') !== null, 'the page broke');
  if (card('backups')) {
    for (const [field, value] of typed) {
      rule(undone.has(field) || input(field)!.value === value, 'what was typed is gone');
    }
  }
  page.leave();
  spies.forEach((spy) => spy.mockRestore());
  return { broken: [...broken], seen };
}

const PRICES: Price[] = ['a-*', 'b-*', 'c-*'].map((modelPattern) => ({
  modelPattern,
  input: 1,
  output: 2,
  cacheRead: 0.1,
  cacheWrite5m: 0,
  cacheWrite1h: 0,
  source: 'shipped',
  updatedAt: '2026-01-01T00:00:00Z',
}));

type Inputs = Record<string, number>;
const inputsOf = (prices: Price[]): Inputs =>
  Object.fromEntries(prices.map(({ modelPattern, input }) => [modelPattern, input]));

/** A server that keeps the prices, and that a second person changes too. */
async function runPrices(seed: number, steps = 30) {
  const { chance, pick } = random(seed);
  const broken = new Set<string>();
  const seen = { saved: 0, unclear: 0, late: 0, others: 0 };
  const rule = (holds: boolean, text: string) => void (holds || broken.add(text));
  const { pending, ask } = queue<{ prices: Price[] }>();
  let stored = structuredClone(PRICES);
  /** What the page took for saved: at first, after a save, and after it showed another's change. */
  let base = inputsOf(PRICES);
  const typed: Inputs = { ...base };
  let since = new Set<string>();
  let pressed: Inputs = { ...base };
  /** What the save that is running has to send, once its first read is answered. */
  let wanted: Inputs | null = null;
  let arrived = false;
  /** What the last read found. */
  let looked: Inputs = {};
  const settle = (inputs: Inputs) => {
    for (const pattern of Object.keys(typed))
      if (!since.has(pattern)) typed[pattern] = inputs[pattern];
  };
  const spies = [
    spyOn(taprootApi, 'accounts').mockResolvedValue({ accounts: [] }),
    spyOn(taprootApi, 'usageSummary').mockResolvedValue({ buckets: [] } as never),
    spyOn(taprootApi, 'prices').mockImplementation(() => ask('read', { prices: stored })),
    spyOn(taprootApi, 'putPrices').mockImplementation((prices) => {
      rule(wanted !== null, 'prices are sent over a change that was not shown');
      if (wanted) {
        rule(
          Bun.deepEquals(inputsOf(prices), wanted),
          'prices are not sent as they stood at the press, over the ones of others'
        );
      }
      seen.saved += 1;
      arrived = chance(0.8);
      if (arrived) stored = structuredClone(prices);
      return arrived ? ask('write', { prices }) : ask('write', { prices: [] });
    }),
  ];
  const page = await mount(createElement(TaprootUsagePage), '/usage?tab=pricing', (text) => {
    if (!text.startsWith('Prices saved')) return;
    // Somebody else may have made the same change, and then the table is as it was wanted.
    rule(arrived || Bun.deepEquals(looked, wanted), 'a save that did not arrive was a success');
    base = { ...wanted! };
    settle(base);
  });
  let isSaving = false;
  const release = async (good = false) => {
    const next = pending.shift();
    if (!next) return;
    const isLost = next.kind === 'write' && !arrived;
    const outcomes =
      next.kind === 'write'
        ? ['whole', 'whole', 'row', 'part', 'lost']
        : ['whole', 'whole', 'whole', 'part', 'lost'];
    const outcome = isLost ? 'lost' : good ? 'whole' : pick(outcomes);
    if (outcome !== 'whole') seen.unclear += 1;
    if (outcome === 'row') next.body.prices.splice(pick([0, 1, 2]), 1);
    if (outcome === 'part') {
      if (chance(0.3)) delete (next.body as Partial<typeof next.body>).prices;
      else
        delete (pick(next.body.prices) as Partial<Price>)[pick(['input', 'modelPattern'] as const)];
    }
    if (next.kind === 'read' && outcome === 'whole') looked = inputsOf(next.body.prices);
    if (isSaving && next.kind === 'read' && wanted === null && outcome === 'whole') {
      const now = inputsOf(next.body.prices);
      const patterns = Object.keys(now);
      const mine = (pattern: string) => pressed[pattern] !== base[pattern];
      const merged = Object.fromEntries(
        patterns.map((pattern) => [pattern, mine(pattern) ? pressed[pattern] : now[pattern]])
      );
      const isConflict = patterns.some(
        (pattern) =>
          mine(pattern) && now[pattern] !== base[pattern] && now[pattern] !== pressed[pattern]
      );
      if (isConflict) {
        base = now;
        settle(merged);
      } else wanted = merged;
    }
    await act(async () => {
      if (outcome === 'lost') next.fail();
      else next.answer(next.body);
      await new Promise((resolve) => setImmediate(resolve));
    });
  };
  await release(true);
  const input = (pattern: string) =>
    page.container.querySelector<HTMLInputElement>(`input[aria-label="${pattern} Input"]`);
  const button = () =>
    [...page.container.querySelectorAll('button')].find((b) => /^Sav/.test(b.textContent!))!;
  for (let i = 0; i < steps && input('a-*'); i += 1) {
    const step = pick(['type', 'type', 'save', 'release', 'release', 'release', 'other']);
    if (step === 'type') {
      const pattern = pick(Object.keys(typed));
      const value = pick([1, 2, 3, 4]);
      // The same text again is no edit to a browser either.
      if (input(pattern)!.value === String(value)) continue;
      if (pending.length > 0) seen.late += 1;
      await type(input(pattern)!, String(value));
      typed[pattern] = value;
      since.add(pattern);
    }
    if (step === 'other') {
      const pattern = pick(Object.keys(typed));
      const value = pick([1, 2, 3, 4]);
      stored = stored.map((p) => (p.modelPattern === pattern ? { ...p, input: value } : p));
      seen.others += 1;
    }
    if (step === 'save' && pending.length === 0) {
      pressed = { ...typed };
      since = new Set();
      wanted = null;
      isSaving = true;
      await act(async () => button().click());
    }
    if (step === 'release') await release();
    if (pending.length === 0) isSaving = false;
  }
  for (let i = 0; i < 4; i += 1) await release(true);
  for (const [pattern, value] of Object.entries(typed)) {
    rule(input(pattern)?.value === String(value), 'a typed price is gone, or an old one stays');
  }
  page.leave();
  spies.forEach((spy) => spy.mockRestore());
  return { broken: [...broken], seen };
}

const [FIRST, RUNS] = (process.env.SETTINGS_RUNS ?? '1:120').split(':').map(Number);
for (const [name, run] of [
  ['settings', runSettings],
  ['prices', runPrices],
] as const) {
  test(`whatever answers lose and whenever somebody types, a save of ${name} does what it was pressed for`, async () => {
    const total = { saved: 0, unclear: 0, late: 0, others: 0 };
    const broken: Record<string, number[]> = {};
    for (let seed = FIRST; seed < FIRST + RUNS; seed += 1) {
      const result = await run(seed);
      for (const text of result.broken) (broken[text] ??= []).push(seed);
      for (const key of Object.keys(total) as (keyof typeof total)[]) {
        total[key] += result.seen[key];
      }
    }
    if (process.env.SETTINGS_RUNS) console.log(JSON.stringify(total));
    expect(broken).toEqual({});
    expect(Math.min(total.saved, total.unclear, total.late)).toBeGreaterThan(5);
  }, 60_000);
}
