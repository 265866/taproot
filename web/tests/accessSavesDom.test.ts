/**
 * The Access page in a DOM (happy-dom) over a server whose answers come in any order, fail, or leave
 * something out, while two people change access. A save sends what was unsaved when Save was
 * pressed, and an answer that is not whole is never taken for what is saved.
 */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { AddressGrant, DeviceGrant } from '@/services/api/taproot';
import { data } from './fixtures/accessDevices';

const NativeResponse = Response;
GlobalRegistrator.register({ url: 'http://localhost/' });
let answer: (url: string, init?: RequestInit) => Promise<Response> = () => Promise.reject();
const { fetch: domFetch } = globalThis;
const testFetch = ((url: unknown, init?: RequestInit) => answer(String(url), init)) as typeof fetch;

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { createTaprootClient, taprootApi } = await import('@/services/api/taproot');
const { useNotificationStore } = await import('@/stores');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { TaprootAccessPage } = await import('@/features/taproot-access/TaprootAccessPage');
const { createApp } = await import('./helpers/withAppRouter');
const { random } = await import('./helpers/random');

const spies: Array<{ mockRestore: () => void }> = [];
const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.fetch = testFetch;
  // The shared client keeps the `fetch` it was made with, which may be another test's.
  const client = createTaprootClient(undefined, testFetch);
  for (const name of ['me', 'putSettings', 'accessDevices'] as const) {
    spies.push(spyOn(taprootApi, name).mockImplementation(client[name] as never));
  }
});
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  globalThis.fetch = domFetch;
  spies.forEach((spy) => spy.mockRestore());
  GlobalRegistrator.unregister();
});

const [DESK, WORK, CI] = ['nDESKCNTRL', 'nWORKCNTRL', 'nCICNTRL'];
const OLD = 'nOLDCNTRL';
const NAMES: Record<string, string> = {
  [DESK]: 'alice-desktop',
  [WORK]: 'alice-work-laptop',
  [CI]: 'ci-runner',
};
const me = {
  login: 'alice@github',
  displayName: 'Alice',
  node: 'desk',
  nodeId: DESK,
  via: 'tailnet',
};
const devices = data.devices.filter(({ id }) => ['nHOSTCNTRL', DESK, WORK, CI, OLD].includes(id));

/** A permission, an address, or a device that is gone. */
type Slot = string;
const SWITCHES = [DESK, WORK, CI].flatMap((id) => [`${id} proxy`, `${id} admin`]);
const ADDRESS = 'address';
interface Lists {
  version: string;
  devices: DeviceGrant[];
  addresses: AddressGrant[];
}
const slotsOf = (lists: Pick<Lists, 'devices' | 'addresses'>) => {
  const on = new Set<Slot>(lists.addresses.length > 0 ? [ADDRESS] : []);
  for (const { id, proxy, admin } of lists.devices) {
    if (proxy) on.add(`${id} proxy`);
    if (admin) on.add(`${id} admin`);
  }
  return on;
};

interface Pending {
  kind: 'lists' | 'me' | 'save';
  body: unknown;
  status: number;
  answer: (response: Response) => void;
  fail: () => void;
}
/** An edit made by hand, until a save used it. */
interface Wish {
  to: boolean;
  /** Somebody else changed the device since, or had done it before. */
  touched: boolean;
}
type Wishes = Map<Slot, Wish>;

/** One run. Returns the rules it broke, and how often each thing happened. */
async function run(seed: number, steps = 28) {
  const { chance, pick } = random(seed);
  const broken = new Set<string>();
  const seen = { saved: 0, unclear: 0, refused: 0, late: 0, blocked: 0 };
  const rule = (holds: boolean, text: string) => void (holds || broken.add(text));

  let version = 0;
  let lists: Lists = {
    version: 'v0',
    devices: devices
      .filter((d) => !d.server && (d.proxy || d.admin))
      .map(({ id, name, label, proxy, admin }) => ({ id, name, label, proxy, admin })),
    addresses: data.addresses,
  };
  const change = (next: Partial<Lists>) =>
    (lists = { ...lists, ...next, version: `v${++version}` });
  const roster = () => ({
    enabled: true,
    version: lists.version,
    forgetAfterHours: 24,
    requests: [],
    addresses: lists.addresses,
    devices: devices
      .map((d) => {
        const grant = lists.devices.find(({ id }) => id === d.id);
        return {
          ...d,
          proxy: d.server || (grant?.proxy ?? false),
          admin: grant?.admin ?? false,
          label: grant?.label ?? '',
        };
      })
      .filter((d) => d.onTailnet || d.proxy || d.admin),
  });

  const pending: Pending[] = [];
  const wishes: Wishes = new Map();
  /** The edits there were as Save was pressed. */
  let pressed: Wishes = new Map();
  /** The page was given a version, and a save ended in a way that says nothing. */
  let versioned = false;
  let unclear = false;
  let trusted = true;
  /** What the last save took away. */
  let taken: Slot[] = [];
  const read: Set<Slot>[] = [];

  const store = (sent: Partial<Lists>) => {
    rule(!versioned || !!sent.version, 'a save is sent without a version');
    rule(!unclear, 'a save is sent before a whole read');
    if (sent.version && sent.version !== lists.version) {
      seen.refused += 1;
      return { status: 409, body: { error: { code: 'access_changed', message: 'changed' } } };
    }
    taken = [];
    const before = slotsOf(lists);
    const after = slotsOf({ devices: sent.devices ?? [], addresses: sent.addresses ?? [] });
    for (const slot of [...SWITCHES, ADDRESS, `${OLD} proxy`]) {
      if (before.has(slot) === after.has(slot)) continue;
      const wish = pressed.get(slot);
      const asked = wish?.to === after.has(slot);
      rule(
        asked,
        wishes.get(slot)?.to === after.has(slot) && !wish
          ? 'a save sends an edit made after it was pressed'
          : 'a save changes what nobody asked for'
      );
      // One click is good for one change.
      if (wish && wishes.get(slot) === wish) wishes.delete(slot);
      if (wish && !wish.to) taken.push(slot);
      pressed.delete(slot);
    }
    rule(after.has(`${DESK} admin`) || !before.has(`${DESK} admin`), 'the own device loses Admin');
    change({ devices: sent.devices ?? [], addresses: sent.addresses ?? [] });
    seen.saved += 1;
    return { status: 200, body: { access: { enabled: true, ...lists } } };
  };
  answer = (url, init) =>
    new Promise((resolve, reject) => {
      const kind = url.endsWith('/me') ? 'me' : url.endsWith('/settings') ? 'save' : 'lists';
      const { status, body } =
        kind === 'save'
          ? store(JSON.parse(String(init?.body)).access)
          : { status: 200, body: kind === 'me' ? me : roster() };
      pending.push({
        kind,
        status,
        body: structuredClone(body),
        answer: resolve,
        fail: () => reject(new TypeError('Failed to fetch')),
      });
    });

  /** Leaves out one field, somewhere in an answer. */
  const lose = ({ kind, body }: Pending) => {
    const whole = (kind === 'save' ? (body as { access: Lists }).access : body) as Record<
      string,
      unknown
    >;
    const rows = [...(kind === 'me' ? [] : (whole.devices as Record<string, unknown>[]))];
    const from = chance(0.5) || rows.length === 0 ? whole : pick(rows);
    const fields =
      kind === 'me'
        ? ['nodeId', 'via']
        : from === whole
          ? ['version', 'version', 'devices', 'addresses']
          : ['id', 'proxy', 'admin', 'label'];
    delete from[pick(fields)];
  };
  const release = async (good = false) => {
    const next = good ? pending[0] : pick(pending);
    if (!next) return;
    pending.splice(pending.indexOf(next), 1);
    const outcome = good ? 'whole' : pick(['whole', 'whole', 'whole', 'part', 'part', 'lost']);
    const whole = outcome === 'whole';
    if (outcome === 'part' && next.status === 200) lose(next);
    if (next.kind === 'save') {
      trusted = whole && next.status === 200;
      if (!whole || next.status !== 200) unclear = whole ? unclear : true;
      if (!whole) {
        seen.unclear += 1;
        // Nobody can tell whether it is taken, so it stays an edit.
        for (const slot of taken) {
          if (!wishes.has(slot)) wishes.set(slot, { to: false, touched: true });
        }
      }
    }
    if (next.kind === 'lists' && whole) {
      versioned = true;
      unclear = false;
      read.push(slotsOf(next.body as Lists));
    }
    // What is there already is done, also when somebody else did it and takes it back later. The page
    // shows lists once it has read the viewer too, so an answer counts for a while.
    for (const [slot, wish] of wishes) {
      if (read.slice(-3).some((now) => now.has(slot) === wish.to)) wish.touched = true;
    }
    await act(async () => {
      if (outcome === 'lost') next.fail();
      else {
        next.answer(
          new NativeResponse(JSON.stringify(next.body), {
            status: next.status,
            headers: { 'content-type': 'application/json' },
          })
        );
      }
      // The page looks at a copy of the answer first, so it takes a few turns.
      await new Promise((resolve) => setImmediate(resolve));
    });
  };

  const { showNotification } = useNotificationStore.getState();
  useNotificationStore.setState({
    showNotification: (text) => {
      if (text === 'Access saved') rule(trusted, 'an answer that left something out was a success');
    },
  });
  const { element } = createApp({ '/access': createElement(TaprootAccessPage) }, ['/access']);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));

  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => !b.closest('[inert]') && (b.getAttribute('aria-label') ?? b.textContent) === name
    );
  const labelOf = (slot: Slot) => {
    if (slot === ADDRESS) return 'Proxy for 192.0.2.20/32';
    const [id, permission] = slot.split(' ');
    return `${permission === 'proxy' ? 'Proxy' : 'Admin'} for ${NAMES[id]}`;
  };
  const position = (slot: Slot) => button(labelOf(slot))?.getAttribute('aria-checked') === 'true';
  const click = async (slot: Slot) => {
    const target = button(labelOf(slot));
    if (!target) return;
    const before = position(slot);
    await act(async () => target.click());
    if (position(slot) === before) return;
    const last = wishes.get(slot);
    const undoes = last !== undefined && last.to === before;
    const running = pending.some(({ kind }) => kind === 'save');
    // Undoing an edit leaves none, unless a save or somebody else had to do with it meanwhile.
    if (undoes && !running && !last.touched) wishes.delete(slot);
    else wishes.set(slot, { to: !before, touched: undoes || unclear });
  };
  const forget = async () => {
    const target = button('Forget old-laptop') ?? button('Keep old-laptop');
    if (!target) return;
    const to = target.textContent === 'Forget';
    await act(async () => target.click());
    if (to) wishes.set(`${OLD} proxy`, { to: false, touched: false });
    else wishes.delete(`${OLD} proxy`);
  };
  const save = async () => {
    const target = button('Save');
    if (!target) return;
    if (target.getAttribute('aria-disabled') === 'true') seen.blocked += 1;
    // A press that sends nothing changes nothing about the one before.
    const before = pressed;
    pressed = new Map(wishes);
    const asked = pending.length;
    await act(async () => target.click());
    if (pending.length === asked) pressed = before;
  };
  const other = () => {
    const slot = pick([...SWITCHES.slice(2), ADDRESS]);
    if (slot === ADDRESS) {
      change({ addresses: lists.addresses.length > 0 ? [] : data.addresses });
    } else {
      const [id, field] = slot.split(' ') as [string, 'proxy' | 'admin'];
      const device = devices.find((d) => d.id === id)!;
      const grant = lists.devices.find((d) => d.id === id) ?? {
        id,
        name: device.name,
        label: '',
        proxy: false,
        admin: false,
      };
      const next = { ...grant, [field]: !grant[field] };
      const rest = lists.devices.filter((d) => d.id !== id);
      change({ devices: next.proxy || next.admin ? [...rest, next] : rest });
    }
    for (const [key, wish] of wishes)
      if (key.split(' ')[0] === slot.split(' ')[0]) wish.touched = true;
  };

  await release(chance(0.8));
  await release(chance(0.8));
  for (let i = 0; i < steps; i += 1) {
    const step = pick([
      'click',
      'click',
      'click',
      'save',
      'save',
      'release',
      'release',
      'release',
      'other',
      'refresh',
      'forget',
    ]);
    if (step === 'click') {
      if (pending.some(({ kind }) => kind === 'save')) seen.late += 1;
      await click(pick([...SWITCHES, ADDRESS]));
    }
    if (step === 'save') await save();
    if (step === 'release') await release();
    if (step === 'other') other();
    if (step === 'forget') await forget();
    if (step === 'refresh') await act(async () => void triggerHeaderRefresh());
  }
  // Then everything is answered, and the lists are read once more.
  const settle = async () => {
    for (let i = 0; i < 40 && pending.length > 0; i += 1) await release(true);
  };
  await settle();
  await act(async () => void triggerHeaderRefresh());
  await settle();
  const questions =
    container.textContent!.includes('wait for you') ||
    container.textContent!.includes('waits for you');
  for (const [slot, { to, touched }] of wishes) {
    if (touched || slot.startsWith(OLD) || !button(labelOf(slot))) continue;
    rule(position(slot) === to || questions, 'an edit is gone without a word');
  }
  act(() => root.unmount());
  container.remove();
  useNotificationStore.setState({ showNotification });
  return { broken: [...broken], seen };
}

const [FIRST, RUNS] = (process.env.ACCESS_RUNS ?? '1:80').split(':').map(Number);

test('whatever answers lose and whenever somebody clicks, a save does what it was pressed for', async () => {
  const total = { saved: 0, unclear: 0, refused: 0, late: 0, blocked: 0 };
  const broken: Record<string, number[]> = {};
  for (let seed = FIRST; seed < FIRST + RUNS; seed += 1) {
    const result = await run(seed);
    for (const text of result.broken) (broken[text] ??= []).push(seed);
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += result.seen[key];
  }
  if (process.env.ACCESS_RUNS) console.log(JSON.stringify(total));
  expect(broken).toEqual({});
  // Every kind of thing happened, so the runs say something.
  expect(Object.values(total).every((count) => count > 5)).toBe(true);
}, 60_000);
