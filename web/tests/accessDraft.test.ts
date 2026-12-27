/**
 * What the Access page saves when two people change access at once: only edits made on this page are
 * sent, and nothing is given that this person did not give after seeing how it stood.
 */
import { describe, expect, test } from 'bun:test';
import {
  accessUpdate,
  changeCount,
  decide,
  draftAddresses,
  draftLabel,
  draftPermissions,
  heldCount,
  openQuestions,
  questionCount,
  setPermission,
} from '@/features/taproot-access/model/accessModel';
import {
  afterEdit,
  afterFailedSave,
  afterRead,
  afterSave,
  duringSave,
  shownLists,
  type AccessState,
} from '@/features/taproot-access/model/accessState';
import type { AccessDevice, AccessDevices } from '@/services/api/taproot';
import { data } from './fixtures/accessDevices';
import { accessEdits } from './helpers/accessEdits';

type Change = Partial<Pick<AccessDevice, 'proxy' | 'admin' | 'label'>>;
const WORK = 'nWORKCNTRL'; // no permission
const BOB = 'nBOBCNTRL'; // Proxy
const ADDRESS = '192.0.2.20/32';

const lists = (changes: Record<string, Change>, addresses = data.addresses): AccessDevices => ({
  ...data,
  devices: data.devices.map((d) => ({ ...d, ...changes[d.id] })),
  addresses,
});
const row = (state: AccessState, id: string) => shownLists(state).devices.find((d) => d.id === id)!;
/** What a save sends for a device, with nothing for one without a permission. */
function sends(state: AccessState, id: string) {
  const result = accessUpdate(state.data, state.draft, null);
  if (!result.ok) throw new Error(result.error);
  const grant = result.update.devices.find((d) => d.id === id);
  return { proxy: grant?.proxy ?? false, admin: grant?.admin ?? false };
}
const edit = (state: AccessState, change: (edits: ReturnType<typeof accessEdits>) => void) => {
  return afterEdit(state, (draft) => {
    const edits = accessEdits(shownLists(state), draft);
    change(edits);
    return edits.draft;
  });
};
const start = () => afterRead(null, data);
const saved = (after: AccessDevices) => ({
  version: after.version ?? '',
  devices: after.devices
    .filter((d) => !d.server && (d.proxy || d.admin))
    .map(({ id, name, label, proxy, admin }) => ({ id, name, label, proxy, admin })),
  addresses: after.addresses,
});

describe('somebody else changes access while an edit waits', () => {
  for (const field of ['proxy', 'admin'] as const) {
    const other = field === 'proxy' ? 'admin' : 'proxy';
    test(`${field}: turning on one permission leaves the other as the server has it`, () => {
      let state = edit(start(), (e) => e.set(WORK, { proxy: false, admin: false, [field]: true }));
      state = afterRead(state, lists({ [WORK]: { [other]: true } }));
      // Not sent, and the row asks: what the device can do changed since the switch was moved.
      expect(sends(state, WORK)).toMatchObject({ [field]: false, [other]: true });
      expect(openQuestions(row(state, WORK), state.draft)).toEqual([field]);
      expect([
        changeCount(state.data, state.draft),
        questionCount(state.data, state.draft),
      ]).toEqual([0, 1]);
      const yes = { ...state, draft: decide(state.draft, row(state, WORK), field, true) };
      expect(sends(yes, WORK)).toEqual({ proxy: true, admin: true });
      const no = { ...state, draft: decide(state.draft, row(state, WORK), field, false) };
      expect([changeCount(no.data, no.draft), questionCount(no.data, no.draft)]).toEqual([0, 0]);
    });

    test(`${field}: one given by both and taken back by the other stays off`, () => {
      let state = edit(start(), (e) => e.set(WORK, { proxy: false, admin: false, [field]: true }));
      state = afterRead(state, lists({ [WORK]: { [field]: true } }));
      state = afterRead(state, data);
      expect(sends(state, WORK)).toEqual({ proxy: false, admin: false });
      expect(questionCount(state.data, state.draft)).toBe(0);
    });

    test(`${field}: taking it away holds whatever the other did to the device`, () => {
      const both = lists({ [BOB]: { proxy: true, admin: true } });
      let state = edit(afterRead(null, both), (e) =>
        e.set(BOB, { proxy: true, admin: true, [field]: false })
      );
      state = afterRead(state, lists({ [BOB]: { proxy: true, admin: true, label: 'Bob' } }));
      expect(sends(state, BOB)).toMatchObject({ [field]: false, [other]: true });
      expect(questionCount(state.data, state.draft)).toBe(0);
    });
  }

  test('an address is added or switched off alone', () => {
    const state = edit(start(), (e) => {
      e.address(ADDRESS, false);
      e.address('192.0.2.30', true);
    });
    const theirs = [...data.addresses, { cidr: '192.0.2.40/32', note: '' }];
    const next = afterRead(state, lists({}, theirs));
    const result = accessUpdate(next.data, next.draft, null);
    expect(result.ok && result.update.addresses?.map((a) => a.cidr)).toEqual([
      '192.0.2.40/32',
      '192.0.2.30',
    ]);
  });

  test('a device that left the tailnet gets nothing more, and still loses what was taken', () => {
    let state = edit(start(), (e) => {
      e.set(WORK, { proxy: true, admin: false });
      e.set(BOB, { proxy: false, admin: false });
    });
    const gone = lists({});
    gone.devices = gone.devices.map((d) => ({ ...d, onTailnet: d.server }));
    state = afterRead(state, gone);
    expect(sends(state, WORK)).toEqual({ proxy: false, admin: false });
    expect(sends(state, BOB)).toEqual({ proxy: false, admin: false });
    expect(changeCount(state.data, state.draft)).toBe(1);
  });
});

describe('while the tailnet cannot be read', () => {
  /** As the server lists them then: only the devices with a permission, and none on the tailnet. */
  const outage = (from: AccessDevices): AccessDevices => ({
    ...from,
    tailnetError: 'tailscaled does not answer',
    devices: from.devices
      .filter((d) => !d.server && (d.proxy || d.admin))
      .map((d) => ({ ...d, onTailnet: false })),
  });

  test('edits wait, and are there again after it', () => {
    const before = edit(start(), (e) => {
      e.set(WORK, { proxy: true, admin: false });
      e.rename(WORK, 'Desk');
      e.set(BOB, { proxy: true, admin: true });
      e.set('nCICNTRL', { proxy: false, admin: false });
    });
    const during = afterRead(before, outage(data));
    // What can be taken away is still saved. Nothing is given to a device that has no row.
    expect(changeCount(during.data, during.draft)).toBe(1);
    expect(heldCount(during.data, during.draft)).toBe(3);
    expect(sends(during, BOB)).toEqual({ proxy: true, admin: false });
    const after = afterRead(during, data);
    expect(after.draft).toEqual(before.draft);
    expect(heldCount(after.data, after.draft)).toBe(0);
  });

  test('a save leaves them out and keeps them', () => {
    const before = edit(start(), (e) => {
      e.set(WORK, { proxy: true, admin: false });
      e.set(BOB, { proxy: false, admin: false });
    });
    const during = duringSave(afterRead(before, outage(data)));
    const stored = { ...lists({ [BOB]: { proxy: false } }), version: 'v1' };
    const after = afterRead(afterSave(during, saved(stored), data.version), stored);
    expect(sends(after, WORK)).toEqual({ proxy: true, admin: false });
    expect(changeCount(after.data, after.draft)).toBe(1);
  });
});

describe('a save that runs', () => {
  const taken = edit(start(), (e) => e.set(BOB, { proxy: false, admin: false }));
  const without = lists({ [BOB]: { proxy: false } });

  test('its answer is no edit, also when the other gave the permission again', () => {
    let state = afterSave(duringSave(taken), saved(without), data.version);
    expect(changeCount(state.data, state.draft)).toBe(0);
    state = afterRead(state, data);
    expect(row(state, BOB).proxy).toBe(true);
    expect(changeCount(state.data, state.draft)).toBe(0);
  });

  test('a refresh while it runs is no edit, before or after it arrived', () => {
    for (const read of [data, without]) {
      const state = afterSave(afterRead(duringSave(taken), read), saved(without), data.version);
      expect(changeCount(state.data, state.draft) + questionCount(state.data, state.draft)).toBe(0);
    }
  });

  test('a switch, a name, and an address edited meanwhile stay unsaved, and nothing else', () => {
    const during = edit(duringSave(taken), (e) => {
      e.set(WORK, { proxy: true, admin: false });
      e.rename(WORK, 'Desk');
      e.address('192.0.2.99', true);
    });
    const state = afterSave(during, saved(without), data.version);
    expect(sends(state, WORK)).toEqual({ proxy: true, admin: false });
    expect(draftLabel(row(state, WORK), state.draft)).toBe('Desk');
    expect(draftPermissions(row(state, BOB), state.draft)).toEqual({ proxy: false, admin: false });
    expect(changeCount(state.data, state.draft)).toBe(2);
  });

  test('lists read meanwhile are newer than its answer, and so is what was edited on them', () => {
    // The other gave Admin and an address after the save arrived, and a refresh brought both.
    const theirs = { cidr: '192.0.2.50/32', note: '' };
    const newer = {
      ...lists({ [BOB]: { proxy: false }, [WORK]: { admin: true } }, [...data.addresses, theirs]),
      version: 'newer',
    };
    let state = afterRead(duringSave(taken), newer);
    expect(row(state, WORK).admin).toBe(true);
    state = edit(state, (e) => {
      e.set(WORK, { proxy: false, admin: false });
      e.address(theirs.cidr, false);
    });
    state = afterSave(state, saved(without), data.version);
    expect(state.data).toBe(newer);
    expect(changeCount(state.data, state.draft)).toBe(2);
    expect(sends(state, WORK)).toEqual({ proxy: false, admin: false });
    const result = accessUpdate(state.data, state.draft, null);
    expect(result.ok && result.update.version).toBe('newer');
    expect(result.ok && result.update.addresses).toEqual(data.addresses);
  });

  test('what was given back while it ran asks, when nobody knows whether it arrived', () => {
    const during = edit(duringSave(edit(taken, (e) => e.address(ADDRESS, false))), (e) => {
      e.set(BOB, { proxy: true, admin: false });
      e.address(ADDRESS, true);
    });
    const failed = afterFailedSave(during, 'unclear');
    const arrived = afterRead(failed, lists({ [BOB]: { proxy: false } }, []));
    expect(sends(arrived, BOB)).toEqual({ proxy: false, admin: false });
    expect(questionCount(arrived.data, arrived.draft)).toBe(2);
    const not = afterRead(failed, data);
    expect(changeCount(data, not.draft) + questionCount(data, not.draft)).toBe(0);
  });

  test('what is given back after a save without a clear answer asks too, if it arrived', () => {
    const failed = edit(afterFailedSave(duringSave(taken), 'unclear'), (e) =>
      e.set(BOB, { proxy: true, admin: false })
    );
    const arrived = afterRead(failed, lists({ [BOB]: { proxy: false } }));
    expect(openQuestions(row(arrived, BOB), arrived.draft)).toEqual(['proxy']);
    expect(arrived.draft.devices[BOB].proxy?.asks).toBe('unclear');
    expect(sends(arrived, BOB)).toEqual({ proxy: false, admin: false });
    const not = afterRead(failed, data);
    expect(changeCount(data, not.draft) + questionCount(data, not.draft)).toBe(0);
  });

  test('a saved switch moved again meanwhile is a new change', () => {
    const during = edit(duringSave(taken), (e) => e.set(BOB, { proxy: true, admin: false }));
    const state = afterSave(during, saved(without), data.version);
    expect(changeCount(state.data, state.draft)).toBe(1);
    expect(sends(state, BOB)).toEqual({ proxy: true, admin: false });
  });

  test('refused, its edits are unsaved again, and one undone meanwhile is none', () => {
    const state = afterFailedSave(duringSave(taken), 'refused');
    expect(state).toEqual(taken);
    const undone = edit(duringSave(taken), (e) => e.set(BOB, { proxy: true, admin: false }));
    expect(changeCount(data, afterFailedSave(undone, 'refused').draft)).toBe(0);
  });

  test('without a clear answer, what it gave asks and what it took is taken again', () => {
    const both = edit(taken, (e) => {
      e.set(WORK, { proxy: true, admin: false });
      e.address('192.0.2.99', true);
      e.address(ADDRESS, false);
    });
    const failed = afterFailedSave(duringSave(both), 'unclear');
    const lost = afterRead(failed, data);
    expect(sends(lost, WORK)).toEqual({ proxy: false, admin: false });
    expect(sends(lost, BOB)).toEqual({ proxy: false, admin: false });
    expect(questionCount(lost.data, lost.draft)).toBe(2);
    expect(draftAddresses(data.addresses, lost.draft).map(({ on }) => on)).toEqual([false, false]);
    // When the save did arrive, nothing is left to do.
    const arrived = lists({ [BOB]: { proxy: false }, [WORK]: { proxy: true } }, [
      { cidr: '192.0.2.99/32', note: '' },
    ]);
    const done = afterRead(failed, arrived);
    expect(changeCount(arrived, done.draft) + questionCount(arrived, done.draft)).toBe(0);
  });

  test('a permission given by it and taken back while it ran is taken, if it arrived', () => {
    let state = edit(start(), (e) => {
      e.set(WORK, { proxy: true, admin: false });
      e.address('192.0.2.99', true);
    });
    state = edit(duringSave(state), (e) => {
      e.set(WORK, { proxy: false, admin: false });
      e.address('192.0.2.99', false);
    });
    const arrived = lists({ [WORK]: { proxy: true } }, [
      ...data.addresses,
      { cidr: '192.0.2.99', note: '' },
    ]);
    state = afterRead(afterFailedSave(state, 'unclear'), arrived);
    expect(sends(state, WORK)).toEqual({ proxy: false, admin: false });
    expect(draftAddresses(arrived.addresses, state.draft).map(({ on }) => on)).toEqual([
      true,
      false,
    ]);
  });
});

/** A small generator with a seed, so a failing run can be repeated. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
  };
}

/** One permission of a device, or an address. */
type Slot = { id: string; field: 'proxy' | 'admin' } | { cidr: string };
const SLOTS: Slot[] = [
  { id: WORK, field: 'proxy' },
  { id: WORK, field: 'admin' },
  { id: BOB, field: 'proxy' },
  { id: BOB, field: 'admin' },
  { cidr: ADDRESS },
  { cidr: '192.0.2.30/32' },
];
const has = (at: AccessDevices, slot: Slot) =>
  'id' in slot
    ? at.devices.find((d) => d.id === slot.id)![slot.field]
    : at.addresses.some((a) => a.cidr === slot.cidr);
const withSlot = (at: AccessDevices, slot: Slot, on: boolean): AccessDevices =>
  'id' in slot
    ? {
        ...at,
        devices: at.devices.map((d) => (d.id === slot.id ? { ...d, [slot.field]: on } : d)),
      }
    : {
        ...at,
        addresses: [
          ...at.addresses.filter((a) => a.cidr !== slot.cidr),
          ...(on ? [{ cidr: slot.cidr, note: '' }] : []),
        ],
      };
/** A switch turned on: how the server stood then, and whether a save has used it. */
interface Gift {
  saw: boolean[];
  used: boolean;
}

/** The slots whose state somebody looks at when moving this one: both of a device. */
const together = (slot: Slot) =>
  SLOTS.filter((s) => s === slot || ('id' in slot && 'id' in s && s.id === slot.id));
const stateOf = (at: AccessDevices, slot: Slot) => together(slot).map((s) => has(at, s));

/**
 * One random run of this page, a second operator, and a server that applies a save when it arrives
 * and refuses one made from other lists than it has. Returns how often each thing happened.
 */
function run(seed: number, steps = 40) {
  const { chance, pick } = random(seed);
  let server: AccessDevices = { ...data, version: 'v0' };
  let version = 0;
  const change = (next: AccessDevices) => {
    server = { ...next, version: `v${++version}` };
  };
  let state = afterRead(null, server);
  /** What this person gave and did not take back, with how the server stood when they did. */
  const given = new Map<Slot, Gift>();
  /** What this person took away last, while nobody gave it since. */
  const taken = new Set<Slot>();
  const seen = { granted: 0, revoked: 0, asked: 0, refused: 0, lost: 0 };
  let seq = 0;
  let reads: { seq: number; lists: AccessDevices | null }[] = [];
  let save: {
    update: NonNullable<ReturnType<typeof update>>;
    gives: Map<Slot, Gift>;
    arrived: 'no' | 'yes' | 'refused';
    /** The lists right after it was stored. */
    stored?: AccessDevices;
  };
  let running = false;
  let late: (() => void)[] = [];

  function update() {
    const result = accessUpdate(state.data, state.draft, null);
    if (!result.ok) throw new Error(result.error);
    return changeCount(state.data, state.draft) > 0 ? result.update : null;
  }
  const arrive = (sent: typeof save, isLate = false) => {
    if (sent.update.version !== server.version) {
      sent.arrived = 'refused';
      return;
    }
    sent.arrived = 'yes';
    const before = server;
    let next = server;
    for (const slot of SLOTS) {
      const on =
        'id' in slot
          ? (sent.update.devices.find((d) => d.id === slot.id)?.[slot.field] ?? false)
          : (sent.update.addresses ?? []).some((a) => a.cidr === slot.cidr);
      if (on === has(before, slot)) continue;
      next = withSlot(next, slot, on);
      if (!on) seen.revoked++;
      if (!on) continue;
      seen.granted++;
      const gift = sent.gives.get(slot);
      expect({ seed, slot, saw: gift?.saw, used: gift?.used }).toEqual({
        seed,
        slot,
        saw: stateOf(before, slot),
        used: false,
      });
      gift!.used = true;
      if (isLate) taken.delete(slot);
    }
    // This person's own save is no surprise to the edits made on top of it, unless it was lost.
    for (const [slot, gift] of isLate ? [] : given) {
      const [was, now] = [stateOf(before, slot), stateOf(next, slot)];
      gift.saw = gift.saw.map((value, i) => (now[i] === was[i] ? value : now[i]));
    }
    change(next);
    sent.stored = server;
  };
  /** What is off in the newest lists is taken. Whoever gives it after that gives it anew. */
  const forgetTaken = (newest: AccessDevices) => {
    for (const slot of taken) if (!has(newest, slot)) taken.delete(slot);
  };
  /** The lists read while a save runs, which are newer than its answer. */
  let readMeanwhile: AccessDevices | null = null;
  const land = (lists: AccessDevices) => {
    state = afterRead(state, lists);
    if (lists.version !== save?.update.version) readMeanwhile = lists;
    forgetTaken(shownLists(state));
  };
  const click = (slot: Slot) => {
    const shown = shownLists(state);
    let on: boolean;
    if ('id' in slot) {
      const device = shown.devices.find((d) => d.id === slot.id)!;
      if (openQuestions(device, state.draft).includes(slot.field) && chance(0.7)) {
        seen.asked++;
        const apply = chance(0.5);
        state = afterEdit(state, (draft) => decide(draft, device, slot.field, apply));
        on = apply;
      } else {
        on = !draftPermissions(device, state.draft)[slot.field];
        state = afterEdit(state, (draft) => setPermission(draft, device, slot.field, on));
      }
    } else {
      const entry = draftAddresses(shown.addresses, state.draft).find(
        ({ address }) => address.cidr === slot.cidr
      );
      on = !entry?.on;
      state = edit(state, (e) => e.address(slot.cidr, on));
    }
    if (on) {
      // A save still on its way changes this when it arrives.
      const arrived = running && save.arrived === 'yes';
      given.set(slot, { saw: stateOf(arrived ? shown : state.data, slot), used: false });
      taken.delete(slot);
    } else {
      given.delete(slot);
      // Undoing an edit takes nothing away.
      if (has(shown, slot)) taken.add(slot);
    }
  };
  const startSave = () => {
    const next = running ? null : update();
    if (!next) return;
    save = { update: next, gives: new Map(given), arrived: 'no' };
    running = true;
    readMeanwhile = null;
    seq++;
    state = duringSave(state);
  };
  const endSave = (how: 'answer' | 'refuse' | 'lose') => {
    running = false;
    if (how === 'answer' && save.arrived === 'no') arrive(save);
    if (how === 'answer' && save.arrived === 'yes') {
      // The answer is what the save stored, whatever came after it.
      state = afterSave(state, saved(save.stored!), save.update.version);
      forgetTaken(readMeanwhile ?? save.stored!);
      seq++;
    } else if (save.arrived === 'refused' && how !== 'lose') {
      seen.refused++;
      state = afterFailedSave(state, 'outdated');
      seq++;
    } else if (how === 'refuse' && save.arrived === 'no') {
      seen.refused++;
      state = afterFailedSave(state, 'refused');
      // Nothing was given, so taking it back while the save ran left nothing to do.
      for (const slot of taken) if (!has(state.data, slot)) taken.delete(slot);
    } else {
      seen.lost++;
      state = afterFailedSave(state, 'unclear');
      const sent = save;
      if (sent.arrived === 'no' && chance(0.3)) late.push(() => arrive(sent, true));
      seq++;
    }
    if (chance(0.8)) land(server);
  };

  for (let i = 0; i < steps; i++) {
    const step = pick(['click', 'click', 'other', 'read', 'look', 'land', 'save', 'arrive', 'end']);
    if (step === 'click') click(pick(SLOTS));
    if (step === 'other') {
      const slot = pick(SLOTS);
      const on = !has(server, slot);
      change(withSlot(server, slot, on));
      if (on) taken.delete(slot);
    }
    if (step === 'read') reads.push({ seq: ++seq, lists: null });
    if (step === 'look') for (const read of reads) read.lists ??= server;
    if (step === 'land' && reads.length > 0) {
      const read = pick(reads);
      reads = reads.filter((other) => other !== read);
      if (read.seq === seq) land(read.lists ?? server);
    }
    if (step === 'save') startSave();
    if (step === 'arrive' && running && save!.arrived === 'no') arrive(save!);
    if (step === 'end' && running) endSave(pick(['answer', 'answer', 'refuse', 'lose']));
    if (chance(0.1)) late.shift()?.();
  }
  // Then nobody else changes anything, and this person saves what is left.
  for (const arriveLate of late) arriveLate();
  late = [];
  if (running) endSave('answer');
  for (let i = 0; i < 2; i++) {
    land(server);
    startSave();
    if (running) endSave('answer');
  }
  land(server);
  expect({ seed, left: changeCount(state.data, state.draft) }).toEqual({ seed, left: 0 });
  for (const slot of taken)
    expect({ seed, slot, on: has(server, slot) }).toMatchObject({ on: false });
  return seen;
}

test('in any order, a save gives only what was given here after seeing how it stood', () => {
  const total = { granted: 0, revoked: 0, asked: 0, refused: 0, lost: 0 };
  for (let seed = 1; seed <= 4000; seed++) {
    const seen = run(seed);
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += seen[key];
  }
  // Every kind of thing happened, so the runs say something.
  expect(Object.values(total).every((count) => count > 200)).toBe(true);
});
