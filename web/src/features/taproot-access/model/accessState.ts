/**
 * The Access page's lists and edits through reads and saves. Reads never make an edit, a save uses
 * up what it sent, and a save that failed gives it back.
 */
import type { AccessDevices, AddressGrant, DeviceGrant } from '@/services/api/taproot';
import {
  canonicalText,
  draftFrom,
  isHeld,
  openQuestions,
  PERMISSIONS,
  reconcile,
  withEdit,
  withQuestions,
  type AccessDraft,
  type EditField,
} from './accessModel';

export interface AccessState {
  /** What the server said last. */
  data: AccessDevices;
  /** The edits not saved yet. */
  draft: AccessDraft;
  /** The edits a running save took. */
  sent: AccessDraft | null;
  /**
   * A write ended without a clear answer, or was refused because the lists changed. `data` is what
   * was read before it, and nothing is saved over it until the lists were read again.
   */
  stale: boolean;
}

/** Splits a draft into what a save sends and what waits for a decision. */
function takeStanding(
  data: AccessDevices,
  draft: AccessDraft
): { sent: AccessDraft; rest: AccessDraft } {
  let sent = draft;
  let rest = draftFrom();
  const devices = new Map(data.devices.map((device) => [device.id, device]));
  for (const [id, edits] of Object.entries(draft.devices)) {
    const device = devices.get(id);
    const waits = device ? openQuestions(device, draft) : [];
    for (const field of Object.keys(edits) as EditField[]) {
      if (!waits.includes(field) && !isHeld(device, edits[field]!)) continue;
      rest = withEdit(rest, id, field, edits[field]);
      sent = withEdit(sent, id, field, undefined);
    }
  }
  return {
    sent: { ...sent, add: draft.add.filter((entry) => !entry.asks) },
    rest: { ...rest, add: draft.add.filter((entry) => entry.asks) },
  };
}

/** The server's lists as they are if a save that is on its way arrives. */
function withSent(data: AccessDevices, sent: AccessDraft): AccessDevices {
  const added = new Set(sent.add.map(({ address }) => canonicalText(address.cidr)));
  return {
    ...data,
    devices: data.devices
      .filter((device) => !sent.forget.includes(device.id))
      .map((device) => {
        const edits = sent.devices[device.id];
        if (!edits) return device;
        return {
          ...device,
          proxy: edits.proxy?.to ?? device.proxy,
          admin: edits.admin?.to ?? device.admin,
          label: edits.label?.to ?? device.label,
        };
      }),
    addresses: [
      ...data.addresses.filter(
        ({ cidr }) => !sent.remove.includes(canonicalText(cidr)) && !added.has(canonicalText(cidr))
      ),
      ...sent.add.map(({ address }) => address),
    ],
  };
}

/**
 * The draft after a save that did not go through: the edits it held, then what was edited while it
 * ran. Undoing an edit meanwhile leaves none that lasts once the lists are compared. With `unsure`
 * nobody knows whether the save arrived, so nothing is given again before somebody has looked, and
 * turning a permission back on counts, because it may be off by now.
 */
function putBack(sent: AccessDraft, later: AccessDraft, unsure: boolean): AccessDraft {
  let next: AccessDraft = {
    ...sent,
    forget: [...new Set([...sent.forget, ...later.forget])],
    add: unsure ? sent.add.map((entry) => ({ ...entry, asks: 'unclear' as const })) : sent.add,
  };
  if (unsure) {
    for (const [id, edits] of Object.entries(sent.devices)) {
      for (const field of PERMISSIONS) {
        const edit = edits[field];
        if (!edit) continue;
        next = withEdit(
          next,
          id,
          field,
          edit.to ? { ...edit, asks: 'unclear' } : { ...edit, unsure: true }
        );
      }
    }
  }
  for (const [id, edits] of Object.entries(later.devices)) {
    const before = sent.devices[id];
    for (const field of PERMISSIONS) {
      const edit = edits[field];
      if (!edit) continue;
      const first = before?.[field];
      if (first) {
        // It turned back what was sent. What was taken back must be off, whoever else gave it. What
        // was given back is as it was, unless the save may have arrived, or somebody else took it
        // too. Then it is off, and that is a question.
        next = withEdit(
          next,
          id,
          field,
          edit.to
            ? { ...edit, seen: edit.under ?? edit.seen, asks: unsure ? 'unclear' : 'changed' }
            : { ...edit, ...(unsure ? { unsure: true as const } : {}) }
        );
        continue;
      }
      // It was made on what was sent for the device's other permission, which may not be there.
      const onSent = edit.to && !edit.asks && (before?.proxy || before?.admin);
      next = withEdit(next, id, field, {
        ...edit,
        seen: edit.under ?? edit.seen,
        ...(unsure && onSent ? { asks: 'unclear' } : {}),
      });
    }
    if (edits.label) {
      const seen = before?.label?.seen ?? edits.label.seen;
      next = withEdit(
        next,
        id,
        'label',
        edits.label.to === seen ? undefined : { ...edits.label, seen }
      );
    }
  }
  const key = (entry: { address: AddressGrant }) => canonicalText(entry.address.cidr);
  const readded = later.add.filter((entry) => sent.remove.includes(key(entry)));
  const removed = later.remove.filter((k) => sent.add.some((entry) => key(entry) === k));
  return {
    ...next,
    add: [
      ...next.add.filter((entry) => !removed.includes(key(entry))),
      ...later.add.map((entry) =>
        readded.includes(entry)
          ? { ...entry, asks: unsure ? ('unclear' as const) : ('changed' as const) }
          : entry
      ),
    ],
    remove: [
      ...sent.remove.filter((k) => !readded.some((entry) => key(entry) === k)),
      ...later.remove,
    ],
  };
}

/** What the answer of a save says is stored. */
export interface SavedAccess {
  version: string;
  devices: DeviceGrant[];
  addresses: AddressGrant[];
}

/** The server's lists after a save that said what it stored, when they cannot be read again. */
function withSaved(data: AccessDevices, access: SavedAccess): AccessDevices {
  const grants = new Map(access.devices.map((grant) => [grant.id, grant]));
  return {
    ...data,
    version: access.version,
    addresses: access.addresses,
    devices: data.devices
      .filter((device) => device.server || device.onTailnet || grants.has(device.id))
      .map((device) => {
        if (device.server) return device;
        const grant = grants.get(device.id);
        return {
          ...device,
          proxy: grant?.proxy ?? false,
          admin: grant?.admin ?? false,
          label: grant?.label ?? '',
        };
      }),
  };
}

const contents = (devices: readonly DeviceGrant[], addresses: readonly AddressGrant[]) =>
  JSON.stringify([
    devices.map(({ id, proxy, admin }) => `${id} ${proxy} ${admin}`).sort(),
    addresses.map(({ cidr }) => canonicalText(cidr)).sort(),
  ]);

/** Whether the lists an answer says are stored are those that were sent. */
export const isStored = (
  saved: SavedAccess,
  sent: { devices?: DeviceGrant[]; addresses?: AddressGrant[] }
) =>
  contents(saved.devices, saved.addresses) ===
  contents(sent.devices ?? saved.devices, sent.addresses ?? saved.addresses);

/** The lists as the page shows them, without the draft: a save that runs counts as done. */
export const shownLists = ({ data, sent }: AccessState) => (sent ? withSent(data, sent) : data);

const settled = (state: AccessState): AccessState => ({
  ...state,
  draft: reconcile(shownLists(state), state.draft),
});

/**
 * The state once the lists were read. What a running save sent is only marked: when the save fails,
 * somebody else gave it, and may have taken it back since.
 */
export function afterRead(state: AccessState | null, data: AccessDevices): AccessState {
  let sent = state?.sent ?? null;
  if (sent) {
    const saved = new Set(data.addresses.map(({ cidr }) => canonicalText(cidr)));
    sent = {
      ...withQuestions(data, sent),
      add: sent.add.map((entry) =>
        saved.has(canonicalText(entry.address.cidr)) ? { ...entry, asks: 'changed' } : entry
      ),
    };
  }
  return settled({ data, draft: state?.draft ?? draftFrom(), sent, stale: false });
}

/** The state after an edit. */
export function afterEdit(
  state: AccessState,
  update: (draft: AccessDraft) => AccessDraft
): AccessState {
  let draft = update(state.draft);
  if (state.sent) {
    for (const { id, proxy, admin } of state.data.devices) {
      for (const field of PERMISSIONS) {
        const edit = draft.devices[id]?.[field];
        if (edit && edit !== state.draft.devices[id]?.[field]) {
          draft = withEdit(draft, id, field, { ...edit, under: { proxy, admin } });
        }
      }
    }
  }
  // Lists that may be out of date do not say which edits are none.
  return state.stale ? { ...state, draft } : settled({ ...state, draft });
}

/** The state while a save of the edits runs. Those that wait for a decision stay behind. */
export function duringSave(state: AccessState): AccessState {
  const { sent, rest } = takeStanding(state.data, state.draft);
  return { ...state, draft: rest, sent };
}

/**
 * The state once a save was answered with the lists it stored. `sentWith` is the version it was sent
 * with, which the server had as it took the save. Lists of another version that were read meanwhile
 * are what came after it, so they are newer than this answer and stay.
 */
export const afterSave = (
  state: AccessState,
  saved: SavedAccess,
  sentWith: string | undefined
): AccessState =>
  settled({
    ...state,
    data: state.data.version === sentWith ? withSaved(state.data, saved) : state.data,
    sent: null,
  });

/** How a save failed. `outdated` and `unclear` need the lists read again before anything else. */
export type SaveFailure = 'refused' | 'outdated' | 'unclear';

/** The state once a save failed: its edits are unsaved again. */
export function afterFailedSave(state: AccessState, failure: SaveFailure): AccessState {
  if (!state.sent) return state;
  const draft = putBack(state.sent, state.draft, failure === 'unclear');
  // The lists that are read next say which edits are done, not the ones the page still shows.
  const compare = failure === 'refused' ? reconcile : withQuestions;
  return {
    data: state.data,
    draft: compare(state.data, draft),
    sent: null,
    stale: state.stale || failure !== 'refused',
  };
}
