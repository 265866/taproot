/**
 * The Access page in a DOM (happy-dom) over a server whose answers come in any order, fail, or leave
 * something out, while two people change access. A save sends what was unsaved when Save was
 * pressed, and an answer that is not whole is never taken for what is saved.
 */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { AddressGrant, DeviceGrant } from '@/services/api/taproot';
import { danaRequest, data } from './fixtures/accessDevices';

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
  for (const name of [
    'me',
    'putSettings',
    'accessDevices',
    'allowRequest',
    'dismissRequest',
  ] as const) {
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

const workRequest = { ...danaRequest, nodeId: WORK, name: 'Work', login: 'alice@github' };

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

/** One read of the lists, and of the viewer with it. The page takes both or nothing. */
interface Load {
  id: number;
  lists: Lists;
  /** How many of its answers are still out, and whether one was not whole. */
  open: number;
  bad: boolean;
}
interface Pending {
  load?: Load;
  kind: 'lists' | 'me' | 'save' | 'allow' | 'deny';
  /** A save of one device, by Allow. */
  grants: boolean;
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
  /** The page read lists without the devices of the tailnet since. */
  outage: boolean;
}
type Wishes = Map<Slot, Wish>;

const STEPS = [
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
  'answer',
  'answer',
] as const;
const AROUND_A_SAVE = [
  'newer',
  'newer',
  'other',
  'refresh',
  'release',
  'release',
  'release',
  'click',
] as const;

/** One run. Returns the rules it broke, and how often each thing happened. */
async function run(seed: number, steps = 32) {
  const { chance, pick } = random(seed);
  const broken = new Set<string>();
  const seen = { saved: 0, unclear: 0, refused: 0, late: 0, blocked: 0 };
  const rule = (holds: boolean, text: string) => void (holds || broken.add(text));

  let version = 0;
  /** Whether the work laptop asks for access, and whether the old one is on the tailnet again. */
  let asking = true;
  let back = false;
  /** What the Allow form was sent with, and whether its Admin was moved by hand. */
  let form: { proxy: boolean; admin: boolean; moved: boolean } | null = null;
  const answered = new Set<Pending['kind']>();
  let lists: Lists = {
    version: 'v0',
    devices: devices
      .filter((d) => !d.server && (d.proxy || d.admin))
      .map(({ id, name, label, proxy, admin }) => ({ id, name, label, proxy, admin })),
    addresses: data.addresses,
  };
  const change = (next: Partial<Lists>) =>
    (lists = { ...lists, ...next, version: `v${++version}` });
  /** The tailnet cannot be read: the lists have only the devices with a permission. */
  let outage = false;
  const roster = () => ({
    enabled: true,
    ...(outage ? { tailnetError: 'tailscaled does not answer' } : {}),
    version: lists.version,
    forgetAfterHours: 24,
    requests: asking ? [workRequest] : [],
    addresses: lists.addresses,
    devices: devices
      .map((d) => {
        const grant = lists.devices.find(({ id }) => id === d.id);
        return {
          ...d,
          onTailnet: (d.onTailnet || (d.id === OLD && back)) && !outage,
          proxy: d.server || (grant?.proxy ?? false),
          admin: grant?.admin ?? false,
          label: grant?.label ?? '',
        };
      })
      .filter((d) => (outage ? !d.server : d.onTailnet) || (!d.server && (d.proxy || d.admin)))
      .filter((d) => d.onTailnet || d.proxy || d.admin),
  });

  const pending: Pending[] = [];
  const wishes: Wishes = new Map();
  /** The edits there were as Save was pressed. */
  let pressed: Wishes = new Map();
  /** The page was given a version, and a save ended in a way that says nothing. */
  let versioned = false;
  /** The version of the save that runs. */
  let sentWith: string | undefined;
  let unclear = false;
  let trusted = true;
  /** The same for the answers to Allow and Deny. */
  let granted = true;
  let closed = true;
  /** The old laptop was back in the last lists the page read. */
  let lastBack = false;
  /** The page knows what is saved: nothing unclear or refused happened after its last whole read. */
  let known = true;
  /** What the last save took away. */
  let taken: Slot[] = [];
  /** The lists the page has, as far as whole answers in their order tell. */
  let newest = slotsOf(lists);
  /** What the save that runs was pressed for, and whether newer lists were read since. */
  let running: Wishes | null = null;
  let readMeanwhile = false;
  let load: Load | null = null;
  let loads = 0;
  /** Reads asked for before this one are of no use to the page any more. */
  let useful = 1;
  // What is there already is done, also when somebody else did it and takes it back later.
  const settleWishes = () => {
    for (const [slot, wish] of wishes) {
      const shown = running?.get(slot)?.to ?? newest.has(slot);
      if (shown === wish.to) wish.touched = true;
    }
  };

  const allowed = (grant: DeviceGrant) => {
    const before = lists.devices.find(({ id }) => id === grant.id);
    rule(
      grant.id === WORK && grant.proxy === form?.proxy && grant.admin === form.admin,
      'Allow gives something else than its form'
    );
    rule(
      !before?.admin || grant.admin || form?.moved === true,
      'Allow takes Admin away without a word'
    );
    change({ devices: [...lists.devices.filter(({ id }) => id !== grant.id), grant] });
    for (const [slot, wish] of wishes) if (slot.startsWith(WORK)) wish.touched = true;
    seen.saved += 1;
    return { status: 200, body: { access: { enabled: true, ...lists } } };
  };
  const store = (sent: Partial<Lists> & { device?: DeviceGrant }) => {
    rule(!versioned || !!sent.version, 'a save is sent without a version');
    rule(!unclear, 'a save is sent before a whole read');
    if (!sent.device) {
      sentWith = sent.version;
      readMeanwhile = false;
    }
    if (sent.version && sent.version !== lists.version) {
      seen.refused += 1;
      return { status: 409, body: { error: { code: 'access_changed', message: 'changed' } } };
    }
    if (sent.device) return allowed(sent.device);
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
    rule(
      after.has(`${OLD} proxy`) || !before.has(`${OLD} proxy`) || !lastBack,
      'a device that is back is forgotten'
    );
    rule(after.has(`${DESK} admin`) || !before.has(`${DESK} admin`), 'the own device loses Admin');
    change({ devices: sent.devices ?? [], addresses: sent.addresses ?? [] });
    seen.saved += 1;
    return { status: 200, body: { access: { enabled: true, ...lists } } };
  };
  answer = (url, init) =>
    new Promise((resolve, reject) => {
      const kinds: Record<string, Pending['kind']> = {
        me: 'me',
        settings: 'save',
        allow: 'allow',
        dismiss: 'deny',
      };
      const kind = kinds[url.split('/').at(-1)!] ?? 'lists';
      const closes = kind === 'allow' || kind === 'deny';
      if (closes) {
        rule(answered.delete(kind), `${kind} is sent without being asked for`);
        asking = false;
      }
      const { status, body } =
        kind === 'save'
          ? store(JSON.parse(String(init?.body)).access)
          : {
              status: 200,
              body: { me, lists: roster(), allow: { allowed: true }, deny: { dismissed: true } }[
                kind
              ],
            };
      const copy = structuredClone(body);
      if (kind === 'lists') load = { id: ++loads, lists: copy as Lists, open: 0, bad: false };
      const reads = kind === 'lists' || kind === 'me';
      if (reads && load) load.open += 1;
      pending.push({
        kind,
        status,
        body: copy,
        grants: String(init?.body).includes('"device":'),
        ...(reads && load ? { load } : {}),
        answer: resolve,
        fail: () => reject(new TypeError('Failed to fetch')),
      });
    });

  /** Leaves out one field, somewhere in an answer. */
  const lose = ({ kind, body }: Pending) => {
    if (kind === 'allow' || kind === 'deny') {
      delete (body as { allowed?: true }).allowed;
      delete (body as { dismissed?: true }).dismissed;
      return;
    }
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
  const release = async (good = false, from = pending) => {
    // A save is often slower than what is read while it runs.
    const reads = pending.filter(({ kind }) => kind !== 'save');
    const next = good ? from[0] : pick(reads.length > 0 && chance(0.6) ? reads : pending);
    if (!next) return;
    pending.splice(pending.indexOf(next), 1);
    // Most reads work, or the page would seldom see what changed while a save runs.
    const works = next.kind !== 'save' && chance(0.5);
    const outcome =
      good || works ? 'whole' : pick(['whole', 'whole', 'whole', 'part', 'part', 'lost']);
    const whole = outcome === 'whole';
    if (outcome === 'part' && next.status === 200) lose(next);
    if (next.kind === 'allow' || next.kind === 'deny') closed = whole;
    if (next.grants) {
      granted = whole && next.status === 200;
      unclear ||= !whole;
      known &&= granted;
    } else if (next.kind === 'save') {
      trusted = whole && next.status === 200;
      if (!whole || next.status !== 200) unclear = whole ? unclear : true;
      if (!whole) {
        seen.unclear += 1;
        // Nobody can tell whether it is taken, so it stays an edit.
        for (const slot of taken) {
          if (!wishes.has(slot)) wishes.set(slot, { to: false, touched: true, outage: false });
        }
      }
    }
    if (next.load) {
      next.load.open -= 1;
      next.load.bad ||= !whole;
    }
    if (next.kind === 'lists' && whole) {
      versioned = true;
      unclear = false;
      lastBack = (next.body as ReturnType<typeof roster>).devices.some(
        ({ id, onTailnet }) => id === OLD && onTailnet
      );
    }
    const done = next.load;
    if (done && done.open === 0 && !done.bad && done.id === loads && done.id >= useful) {
      newest = slotsOf(done.lists);
      readMeanwhile = done.lists.version !== sentWith;
      known = true;
      settleWishes();
      if ('tailnetError' in done.lists) for (const wish of wishes.values()) wish.outage = true;
    }
    if (next.kind === 'save' && !next.grants) {
      running = null;
      known &&= trusted;
      if (trusted && !readMeanwhile) newest = slotsOf((next.body as { access: Lists }).access);
      if (trusted) settleWishes();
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
      const whole =
        text === 'Access saved'
          ? trusted
          : text === 'Access allowed'
            ? granted && closed
            : !text.startsWith('Request denied') || closed;
      rule(whole, 'an answer that left something out was a success');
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
  /** From the press to the answer, with whatever the page looks at first. */
  const busy = () => container.querySelector('.pg-save-bar [aria-busy="true"]') !== null;
  const click = async (slot: Slot) => {
    const target = button(labelOf(slot));
    if (!target) return;
    const before = position(slot);
    await act(async () => target.click());
    if (position(slot) === before) return;
    const last = wishes.get(slot);
    const undoes = last !== undefined && last.to === before;
    // Undoing an edit leaves none, unless a save or somebody else had to do with it meanwhile.
    if (undoes && !busy() && !last.touched) wishes.delete(slot);
    else wishes.set(slot, { to: !before, touched: undoes || !known, outage: false });
  };
  const forget = async () => {
    const target = button('Forget old-laptop') ?? button('Keep old-laptop');
    if (!target) return;
    const to = target.textContent === 'Forget';
    await act(async () => target.click());
    if (to) wishes.set(`${OLD} proxy`, { to: false, touched: false, outage: false });
    else wishes.delete(`${OLD} proxy`);
  };
  const save = async () => {
    const target = button('Save');
    if (!target) return;
    if (target.getAttribute('aria-disabled') === 'true') seen.blocked += 1;
    // A press that sends nothing changes nothing about the one before.
    const before = [pressed, running, useful] as const;
    [pressed, running, useful] = [new Map(wishes), new Map(wishes), loads + 1];
    const asked = pending.length;
    await act(async () => target.click());
    if (pending.length === asked) [pressed, running, useful] = before;
  };
  /** Opens the Allow form, moves something in it, or sends it; or denies. */
  const answerRequest = async () => {
    const open = container.querySelector<HTMLFormElement>('form[aria-label="Allow Work"]');
    if (!open) {
      const deny = chance(0.3);
      const target = button(deny ? 'Deny Work' : 'Allow Work');
      if (!target || target.getAttribute('aria-disabled') === 'true') return;
      if (deny) answered.add('deny');
      else form = { proxy: true, admin: false, moved: false };
      await act(async () => target.click());
      return;
    }
    const at = (name: string) =>
      open.querySelector<HTMLElement>(`[role="switch"][aria-label="${name}"]`)!;
    const on = (name: string) => at(name).getAttribute('aria-checked') === 'true';
    if (chance(0.4)) {
      const before = on('Admin');
      await act(async () => at('Admin').click());
      if (form && on('Admin') !== before) form.moved = true;
      return;
    }
    if (open.querySelector('[aria-busy="true"]')) return;
    form = { proxy: on('Proxy'), admin: on('Admin'), moved: form?.moved ?? false };
    answered.add('allow');
    await act(async () => open.requestSubmit());
  };
  const other = (): Slot | null => {
    if (chance(0.15)) {
      if (chance(0.5)) back = !back;
      else asking = !asking;
      return null;
    }
    if (chance(0.15)) {
      outage = !outage;
      return null;
    }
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
    return slot;
  };

  await release(chance(0.8));
  await release(chance(0.8));
  for (let i = 0; i < steps; i += 1) {
    // While a save runs, more happens around it.
    const step = pick(running && chance(0.6) ? AROUND_A_SAVE : STEPS);
    if (step === 'click') {
      if (pending.some(({ kind }) => kind === 'save')) seen.late += 1;
      await click(pick([...SWITCHES, ADDRESS]));
    }
    if (step === 'save') await save();
    if (step === 'release') await release();
    // The page looked at the server first, and then sent nothing.
    if (running && !busy()) running = null;
    if (step === 'other') other();
    if (step === 'newer') {
      // A refresh brings what somebody else did, before the save is answered, and is acted on.
      const slot = other();
      await act(async () => void triggerHeaderRefresh());
      const news = pending.filter((item) => item.load?.id === loads);
      while (news.length > 0) {
        await release(true, news);
        news.shift();
      }
      if (slot) await click(slot);
    }
    if (step === 'forget') await forget();
    if (step === 'answer') await answerRequest();
    if (step === 'refresh') await act(async () => void triggerHeaderRefresh());
  }
  // Then everything is answered, and the lists are read once more.
  outage = false;
  const settle = async () => {
    for (let i = 0; i < 40 && pending.length > 0; i += 1) await release(true);
  };
  await settle();
  await act(async () => void triggerHeaderRefresh());
  await settle();
  const questions =
    container.textContent!.includes('wait for you') ||
    container.textContent!.includes('waits for you');
  for (const [slot, { to, touched, outage: away }] of wishes) {
    if (touched || slot.startsWith(OLD) || !button(labelOf(slot))) continue;
    rule(
      position(slot) === to || questions,
      away ? 'an edit is gone after an outage' : 'an edit is gone without a word'
    );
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
