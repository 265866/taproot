/**
 * The Access page's model: sorting devices into sections, the draft of switch changes, and its
 * conversion to a `PUT /settings` access section. The server checks every rule again.
 */
import type {
  AccessDevice,
  AccessDevices,
  AccessRequest,
  AddressGrant,
  DeviceGrant,
  TaprootMe,
  TaprootSettingsUpdate,
} from '@/services/api/taproot';

export interface Permissions {
  proxy: boolean;
  admin: boolean;
}

/**
 * Why an edit waits for a decision and is not sent: the server's state changed after it was made,
 * or a save that gave the permission had no clear answer, so it may have been given and taken back.
 */
export type Asks = 'changed' | 'unclear';

/** A change to one permission. `seen` is what the server gave the device when it was made. */
export interface PermissionEdit {
  to: boolean;
  seen: Permissions;
  /** The same without a save that ran at that moment, for when it fails. */
  under?: Permissions;
  /** A save without a clear answer may have moved this switch, so moving it back counts too. */
  unsure?: true;
  asks?: Asks;
}

export interface LabelEdit {
  to: string;
  seen: string;
  asks?: Asks;
}

export interface DeviceEdits {
  proxy?: PermissionEdit;
  admin?: PermissionEdit;
  label?: LabelEdit;
}

export type EditField = keyof DeviceEdits;

/**
 * What somebody did on this page and has not saved: switches, names, devices to forget, and
 * addresses added or switched off. Nothing else is ever sent as a change. What the server says never
 * becomes an edit, and an edit is used up by the save that takes it.
 */
export interface AccessDraft {
  devices: Record<string, DeviceEdits>;
  forget: string[];
  add: { address: AddressGrant; asks?: Asks; unsure?: true }[];
  /** Addresses switched off, as the server compares them. */
  remove: string[];
}

export const draftFrom = (): AccessDraft => ({ devices: {}, forget: [], add: [], remove: [] });

export const PERMISSIONS = ['proxy', 'admin'] as const;

/**
 * Whether the server still has what an edit was made on. Taking a permission away needs no more than
 * that somebody did. Giving one is another matter once anything about the device's access changed:
 * that may have been to lock it out.
 */
function stands(field: EditField, edits: DeviceEdits, device: AccessDevice): boolean {
  if (field === 'label') return edits.label?.seen === device.label;
  const edit = edits[field];
  if (!edit?.to) return true;
  return edit.seen.proxy === device.proxy && edit.seen.admin === device.admin;
}

/**
 * Whether an edit has no row to show it. A device that the tailnet does not list keeps what it has
 * and can lose it, and gets nothing more.
 */
export const isHeld = (device: AccessDevice | undefined, edit: PermissionEdit | LabelEdit) =>
  !device || (!device.onTailnet && edit.to !== false);

/**
 * How many edits wait for the tailnet: while it cannot be read, the lists have only the devices with
 * a permission. They are neither shown nor saved until then.
 */
export function heldCount(data: AccessDevices, draft: AccessDraft): number {
  if (!data.tailnetError) return 0;
  const devices = new Map(data.devices.map((d) => [d.id, d]));
  return Object.entries(draft.devices).flatMap(([id, edits]) =>
    Object.values(edits).filter((edit: PermissionEdit | LabelEdit) => isHeld(devices.get(id), edit))
  ).length;
}

/** The fields whose edit waits for a decision. */
export function openQuestions(device: AccessDevice, draft: AccessDraft): EditField[] {
  const edits = draft.devices[device.id] ?? {};
  const fields = Object.keys(edits) as EditField[];
  return fields.filter((field) => {
    const edit = edits[field];
    if (!edit?.asks || edit.to === device[field] || isHeld(device, edit)) return false;
    return field !== 'label' || canRename(device, draft);
  });
}

/** A draft with one field's edit replaced, or dropped for `undefined`. */
export function withEdit<F extends EditField>(
  draft: AccessDraft,
  id: string,
  field: F,
  edit: DeviceEdits[F] | undefined
): AccessDraft {
  const edits: DeviceEdits = { ...draft.devices[id], [field]: edit };
  if (edit === undefined) delete edits[field];
  const devices = { ...draft.devices, [id]: edits };
  if (Object.keys(edits).length === 0) delete devices[id];
  return { ...draft, devices };
}

const permissionsOf = ({ proxy, admin }: Permissions): Permissions => ({ proxy, admin });

/**
 * A switch moved by hand. `device` is as the page shows it, without the draft. Moving it back to that
 * leaves no edit, unless a save may have moved it on the server.
 */
export function setPermission(
  draft: AccessDraft,
  device: AccessDevice,
  field: keyof Permissions,
  to: boolean
): AccessDraft {
  const before = draft.devices[device.id]?.[field];
  const unsure = before?.unsure || before?.asks === 'unclear' ? { unsure: true as const } : {};
  return withEdit(
    draft,
    device.id,
    field,
    to === device[field] && !unsure.unsure
      ? undefined
      : { to, seen: permissionsOf(device), ...unsure }
  );
}

export function setLabel(draft: AccessDraft, device: AccessDevice, to: string): AccessDraft {
  const edit = to === device.label ? undefined : { to, seen: device.label };
  return withEdit(draft, device.id, 'label', edit);
}

/** Answers an open question: makes the edit again for what the server has now, or drops it. */
export function decide(
  draft: AccessDraft,
  device: AccessDevice,
  field: EditField,
  apply: boolean
): AccessDraft {
  const edit = draft.devices[device.id]?.[field];
  if (!apply || !edit) return withEdit(draft, device.id, field, undefined);
  return field === 'label'
    ? setLabel(draft, device, (edit as LabelEdit).to)
    : setPermission(draft, device, field, (edit as PermissionEdit).to);
}

export function setForget(draft: AccessDraft, id: string, forget: boolean): AccessDraft {
  const others = draft.forget.filter((other) => other !== id);
  return { ...draft, forget: forget ? [...others, id] : others };
}

/** Switches an address on or off. `saved` are the server's. */
export function setAddress(
  draft: AccessDraft,
  saved: readonly AddressGrant[],
  address: AddressGrant,
  on: boolean
): AccessDraft {
  const key = canonicalText(address.cidr);
  const isSaved = saved.some((a) => canonicalText(a.cidr) === key);
  const same = (cidr: string) => canonicalText(cidr) === key;
  const last = draft.add.find((entry) => same(entry.address.cidr));
  const add = draft.add.filter((entry) => entry !== last);
  const remove = draft.remove.filter((other) => other !== key);
  // A save without a clear answer may have added it, so taking it back counts, and so on.
  const unsure =
    last?.unsure || last?.asks === 'unclear' || (!isSaved && draft.remove.includes(key));
  if (!on) return { ...draft, add, remove: isSaved || unsure ? [...remove, key] : remove };
  // One that is saved is only on again. Should it be gone after all, it is added after a question.
  const entry = { address, ...(isSaved ? { asks: 'changed' as const } : {}) };
  return { ...draft, add: [...add, unsure ? { ...entry, unsure: true } : entry], remove };
}

export interface DraftAddress {
  address: AddressGrant;
  on: boolean;
  saved: boolean;
  /** Added in a save that failed while the addresses changed, and waits for a decision. */
  asks: boolean;
}

/** The addresses as the page lists them: the saved ones, on or off, then the added ones. */
export function draftAddresses(saved: readonly AddressGrant[], draft: AccessDraft): DraftAddress[] {
  const keys = new Set(saved.map(({ cidr }) => canonicalText(cidr)));
  return [
    ...saved.map((address) => ({
      address,
      on: !draft.remove.includes(canonicalText(address.cidr)),
      saved: true,
      asks: false,
    })),
    ...draft.add
      .filter(({ address }) => !keys.has(canonicalText(address.cidr)))
      .map(({ address, asks }) => ({ address, on: !asks, saved: false, asks: asks !== undefined })),
  ];
}

/** Marks the edits made on something else than the server has now: they wait for a decision. */
export function withQuestions(data: AccessDevices, draft: AccessDraft): AccessDraft {
  const devices = { ...draft.devices };
  for (const device of data.devices) {
    const edits = devices[device.id];
    if (!edits) continue;
    const marked = { ...edits };
    for (const field of Object.keys(edits) as EditField[]) {
      const edit = edits[field];
      if (edit && !edit.asks && !stands(field, edits, device)) {
        // Turned back on after a save that may have turned it off: most likely it was that save.
        const own = field !== 'label' && edits[field]?.unsure && edits[field].seen[field];
        Object.assign(marked, { [field]: { ...edit, asks: own ? 'unclear' : 'changed' } });
      }
    }
    devices[device.id] = marked;
  }
  return { ...draft, devices };
}

/**
 * Compares the edits with what the server has now. It drops those that `data` already has, and those
 * of devices and addresses that are gone. While the tailnet cannot be read no device is known to be.
 */
export function reconcile(data: AccessDevices, draft: AccessDraft): AccessDraft {
  let next = withQuestions(data, draft);
  const devices = new Map(data.devices.map((d) => [d.id, d]));
  for (const [id, edits] of Object.entries(draft.devices)) {
    const device = devices.get(id);
    for (const field of Object.keys(edits) as EditField[]) {
      const edit = edits[field];
      if (!edit) continue;
      const gone = !data.tailnetError && isHeld(device, edit);
      // A device that is not listed has no permission, also while the tailnet cannot be read.
      const has = device ? device[field] : field === 'label' ? undefined : false;
      if (gone || edit.to === has) {
        next = withEdit(next, id, field, undefined);
      }
    }
  }
  const saved = new Set(data.addresses.map((a) => canonicalText(a.cidr)));
  return {
    ...next,
    // One that is back is not forgotten, because that would take its access away.
    forget: draft.forget.filter((id) => devices.get(id)?.onTailnet === false),
    add: draft.add.filter(({ address }) => !saved.has(canonicalText(address.cidr))),
    remove: draft.remove.filter((key) => saved.has(key)),
  };
}

/** The switches the draft shows for a device. The server always has Proxy and never Admin. */
export function draftPermissions(device: AccessDevice, draft: AccessDraft): Permissions {
  if (device.server) return { proxy: true, admin: false };
  const edits = draft.devices[device.id];
  const shown = (key: keyof Permissions) => {
    const edit = edits?.[key];
    return edit && !edit.asks && !isHeld(device, edit) ? edit.to : device[key];
  };
  return { proxy: shown('proxy'), admin: shown('admin') };
}

/**
 * Whether the row can be renamed: a label is saved only with a permission, so a device the
 * draft gives none has no name to stage.
 */
export function canRename(device: AccessDevice, draft: AccessDraft): boolean {
  if (device.server || draft.forget.includes(device.id)) return false;
  const p = draftPermissions(device, draft);
  return p.proxy || p.admin;
}

/** The label a row shows: the draft's when the device can keep one, else the saved one. */
export function draftLabel(device: AccessDevice, draft: AccessDraft): string {
  const edit = draft.devices[device.id]?.label;
  return edit && !edit.asks && !isHeld(device, edit) && canRename(device, draft)
    ? edit.to
    : device.label;
}

/** The device the dashboard is open on, when it came through the tailnet. */
export function ownDeviceId(me: TaprootMe | null): string | null {
  return me?.via === 'tailnet' && me.nodeId ? me.nodeId : null;
}

/** Why a switch cannot be changed, or null when it can. */
export type SwitchLock =
  'server_always' | 'server_never' | 'needed_by_you' | 'address_never' | null;

export function proxyLock(device: AccessDevice): SwitchLock {
  return device.server ? 'server_always' : null;
}

/** The server never has Admin, and your own device keeps it. */
export function adminLock(device: AccessDevice, me: TaprootMe | null): SwitchLock {
  if (device.server) return 'server_never';
  if (device.id === ownDeviceId(me)) return 'needed_by_you';
  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NEW_FOR_MS = 7 * DAY_MS;
const IDLE_AFTER_MS = 30 * DAY_MS;

/** A device that joined in the last 7 days and has no permission yet. */
export function isNew(device: AccessDevice, now: number): boolean {
  if (device.server || !device.onTailnet || device.proxy || device.admin || !device.created) {
    return false;
  }
  const created = Date.parse(device.created);
  return Number.isFinite(created) && now - created < NEW_FOR_MS && created <= now + 60_000;
}

/** Offline and last seen more than 30 days ago. */
export function isIdle(device: AccessDevice, now: number): boolean {
  if (device.online || !device.lastSeen) return false;
  const seen = Date.parse(device.lastSeen);
  return Number.isFinite(seen) && now - seen > IDLE_AFTER_MS;
}

/**
 * How a row names a device: the owner's label, else the Tailscale name, else (when Tailscale
 * hides it) the owner and the device's Tailscale IP, which the owner also sees in their own admin
 * console, for the caller to phrase. A device without an IP, such as one no longer on the tailnet,
 * gets 4 characters of its stable ID instead.
 */
export type DeviceName =
  | { kind: 'named'; name: string }
  | { kind: 'unnamed'; owner: string; address: string; suffix: string };

/** The IP a row names a device by: its IPv4, else its first IPv6, else empty. */
function displayAddress(addresses: readonly string[]): string {
  return addresses.find((a) => !a.includes(':')) ?? addresses[0] ?? '';
}

export function deviceName(
  device: Pick<AccessDevice, 'label' | 'name' | 'ownerName' | 'login' | 'id' | 'addresses'>
): DeviceName {
  const name = device.label.trim() || device.name.trim();
  if (name) return { kind: 'named', name };
  return {
    kind: 'unnamed',
    owner: device.ownerName.trim() || device.login.trim(),
    address: displayAddress(device.addresses),
    // Every stable ID ends in CNTRL, so the characters before it tell devices apart.
    suffix: device.id.replace(/CNTRL$/, '').slice(-4),
  };
}

/**
 * The words a search matches for a device: names, owner, ID, tags, and Tailscale IPs, not OS or
 * MagicDNS.
 */
function deviceText(d: AccessDevice): string {
  return [d.label, d.name, d.login, d.ownerName, d.id, ...d.tags, ...d.addresses]
    .join(' ')
    .toLowerCase();
}

export function matchesQuery(text: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || q.split(/\s+/).every((word) => text.toLowerCase().includes(word));
}

export type SectionKind = 'yours' | 'servers' | 'person' | 'removed';

export interface DeviceSection {
  kind: SectionKind;
  /** The owner's login for a person section. */
  login: string;
  /** The owner's display name for a person section, or empty. */
  ownerName: string;
  /** A person section whose devices are outside the server's tailnet. */
  outside: boolean;
  devices: AccessDevice[];
}

export interface AccessLayout {
  /** Yours, Servers, then one section per other person with a granted device. */
  sections: DeviceSection[];
  /** Devices without access that the page folds into one line. */
  folded: AccessDevice[];
  /** Granted devices no longer on the tailnet. */
  removed: DeviceSection | null;
}

const sortKey = (d: AccessDevice) => {
  const name = deviceName(d);
  return (
    name.kind === 'named' ? name.name : `${name.owner} ${name.address || name.suffix}`
  ).toLowerCase();
};
const byName = (a: AccessDevice, b: AccessDevice) =>
  sortKey(a).localeCompare(sortKey(b), undefined, { numeric: true }) || a.id.localeCompare(b.id);

/**
 * Sorts devices into the page's sections. Your logins are the viewer's and those of devices in
 * the tailnet that have Admin. Yours lists their devices, Servers the tagged ones and this
 * server, and each other login with a granted device gets a section of its granted devices.
 * Every remaining device without access (a sharee's, another person's, or one idle for over 30
 * days) is folded. Grouping follows the saved grants, so rows do not jump while switches change.
 */
export function layoutDevices(
  data: AccessDevices,
  me: TaprootMe | null,
  query = '',
  now = Date.now()
): AccessLayout {
  const mine = new Set<string>();
  if (me?.via === 'tailnet' && me.login) mine.add(me.login.toLowerCase());
  for (const d of data.devices) {
    if (d.onTailnet && d.admin && !d.outside && d.login) mine.add(d.login.toLowerCase());
  }
  const yours: AccessDevice[] = [];
  const servers: AccessDevice[] = [];
  const people = new Map<string, AccessDevice[]>();
  const folded: AccessDevice[] = [];
  const removed: AccessDevice[] = [];
  for (const d of data.devices) {
    if (!matchesQuery(deviceText(d), query)) continue;
    if (!d.onTailnet) {
      removed.push(d);
      continue;
    }
    const granted = d.server || d.proxy || d.admin;
    const own = mine.has(d.login.toLowerCase());
    if (!granted && (d.outside || isIdle(d, now) || (d.login && !own))) folded.push(d);
    else if (d.server || d.tags.length > 0 || !d.login) servers.push(d);
    else if (own) yours.push(d);
    else people.set(d.login, [...(people.get(d.login) ?? []), d]);
  }
  const section = (kind: SectionKind, devices: AccessDevice[]): DeviceSection => ({
    kind,
    login: '',
    ownerName: '',
    outside: false,
    devices: devices.sort(byName),
  });
  const sections: DeviceSection[] = [];
  if (yours.length) sections.push(section('yours', yours));
  if (servers.length) sections.push(section('servers', servers));
  for (const login of [...people.keys()].sort((a, b) => a.localeCompare(b))) {
    const devices = (people.get(login) ?? []).sort(byName);
    sections.push({
      kind: 'person',
      login,
      ownerName: devices.find((d) => d.ownerName)?.ownerName ?? '',
      outside: devices.some((d) => d.outside),
      devices,
    });
  }
  return {
    sections,
    folded: folded.sort(byName),
    removed: removed.length ? section('removed', removed) : null,
  };
}

/**
 * How many rows the draft changes: devices with changed switches or name, forgotten devices, and
 * added or removed addresses. A name staged for a device the draft gives no permission is not
 * saved, so it is not a change.
 */
export function changeCount(data: AccessDevices, draft: AccessDraft): number {
  let n =
    draft.forget.length +
    draftAddresses(data.addresses, draft).filter((a) => !a.asks && a.on !== a.saved).length;
  for (const d of data.devices) {
    const p = draftPermissions(d, draft);
    if (
      !d.server &&
      (p.proxy !== d.proxy || p.admin !== d.admin || draftLabel(d, draft) !== d.label)
    ) {
      n++;
    }
  }
  return n;
}

/** How many edits wait for a decision. A save leaves them out. */
export function questionCount(data: AccessDevices, draft: AccessDraft): number {
  return data.devices.reduce(
    (n, device) => n + openQuestions(device, draft).length,
    draftAddresses(data.addresses, draft).filter(({ asks }) => asks).length
  );
}

export type Validation<T> = { ok: true; update: T } | { ok: false; error: string; detail?: string };

const grantOf = (d: AccessDevice, p: Permissions, label = d.label): DeviceGrant => ({
  id: d.id,
  name: d.name,
  label,
  proxy: p.proxy,
  admin: p.admin,
});

/**
 * The access section to save: every device with a permission, with its draft label, in the
 * server's order, and the addresses. The server's own node is left out, since it always has
 * Proxy and never Admin, and a forgotten device is dropped.
 */
export function accessUpdate(
  data: AccessDevices,
  draft: AccessDraft,
  me: TaprootMe | null
): Validation<NonNullable<TaprootSettingsUpdate['access']>> {
  const devices: DeviceGrant[] = [];
  for (const d of data.devices) {
    if (d.server || draft.forget.includes(d.id)) continue;
    const p = draftPermissions(d, draft);
    if (p.proxy || p.admin) devices.push(grantOf(d, p, draftLabel(d, draft)));
  }
  const own = ownDeviceId(me);
  if (own && !devices.some((d) => d.id === own && d.admin)) return { ok: false, error: 'lockout' };
  const addresses = draftAddresses(data.addresses, draft)
    .filter(({ on }) => on)
    .map(({ address }) => address);
  const update = { devices, addresses };
  // An older server sends no version and checks none.
  return { ok: true, update: data.version ? { version: data.version, ...update } : update };
}

export interface AllowForm extends Permissions {
  /** The label to save; empty for none. */
  name: string;
}

/**
 * The Allow form's starting values: the device's label when the owner gave it one, else the name
 * the device gave itself or its Tailscale name, and its current grants with Proxy on, so Allow
 * as shown gives at least Proxy and never takes Admin away.
 */
export function allowDefaults(request: AccessRequest, device?: AccessDevice): AllowForm {
  return { name: device?.label || request.name, proxy: true, admin: device?.admin ?? false };
}

/** Labels are limited to 64 characters, counted the way the server counts them. */
export const MAX_LABEL_LENGTH = 64;

/** Control and format characters, which the server refuses in a label. */
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}]/u;
/**
 * The space Go's strings.TrimSpace removes. String.prototype.trim also removes U+FEFF, a format
 * character the server refuses, and keeps U+0085.
 */
const EDGE_SPACE =
  /^[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g;

/**
 * Checks a name typed for a device the way the server does, and returns the label to save. A
 * name equal to the Tailscale name saves no label, so the row follows the tailnet.
 */
export function labelFor(raw: string, tailscaleName: string): Validation<string> {
  const label = raw.replace(EDGE_SPACE, '');
  if ([...label].length > MAX_LABEL_LENGTH) {
    return { ok: false, error: 'label_too_long', detail: String(MAX_LABEL_LENGTH) };
  }
  if (HIDDEN_CHARACTERS.test(label)) return { ok: false, error: 'label_invalid' };
  return { ok: true, update: label === tailscaleName ? '' : label };
}

/**
 * The update that allows one request: the requesting device's entry alone, which the server sets
 * and leaves every other device as saved, so a page loaded before another save cannot undo it.
 * Unsaved switch changes are not part of it.
 */
export function allowUpdate(
  data: AccessDevices,
  request: AccessRequest,
  form: AllowForm
): Validation<{ device: DeviceGrant }> {
  if (!form.proxy && !form.admin) return { ok: false, error: 'allow_nothing' };
  const device = data.devices.find((d) => d.id === request.nodeId);
  const name = device?.name ?? '';
  // An untouched name keeps the owner's label exactly.
  const label =
    device?.label && form.name === device.label
      ? ({ ok: true, update: device.label } as const)
      : labelFor(form.name, name);
  if (!label.ok) return label;
  return {
    ok: true,
    update: {
      device: {
        id: request.nodeId,
        name,
        label: label.update,
        proxy: form.proxy,
        admin: form.admin,
      },
    },
  };
}

/** What the page showed when somebody was asked about a request. */
export interface AskedRequest {
  request: AccessRequest;
  /** The requesting device's row, when the lists have it. */
  device: AccessDevice | undefined;
}

const askedAbout = ({ request, device }: AskedRequest) =>
  JSON.stringify([
    [request.nodeId, request.login, request.name, request.outside],
    [device?.proxy ?? false, device?.admin ?? false, device?.label ?? ''],
  ]);

export const sameQuestion = (a: AskedRequest, b: AskedRequest) => askedAbout(a) === askedAbout(b);

/** Whether a request is still open and its device still has what it had when somebody was asked. */
export function stillStands(data: AccessDevices, asked: AskedRequest): boolean {
  const now = openRequest(data, asked.request.nodeId);
  return now !== null && sameQuestion(asked, now);
}

/** A device's open request with its row, or null when there is none. */
export function openRequest(data: AccessDevices, nodeId: string): AskedRequest | null {
  const request = data.requests.find((r) => r.nodeId === nodeId);
  return request ? { request, device: data.devices.find((d) => d.id === nodeId) } : null;
}

/** An address as its bytes (4 or 16) and a prefix length. */
interface Prefix {
  bytes: number[];
  bits: number;
}

function parseIPv4(text: string): number[] | null {
  const parts = text.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^(0|[1-9]\d{0,2})$/.test(p) || Number(p) > 255)) {
    return null;
  }
  return parts.map(Number);
}

function parseIPv6(text: string): number[] | null {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const groups = (half: string): number[] | null => {
    if (half === '') return [];
    const out: number[] = [];
    const parts = half.split(':');
    for (const [i, part] of parts.entries()) {
      if (i === parts.length - 1 && part.includes('.')) {
        const v4 = parseIPv4(part);
        if (!v4) return null;
        out.push(...v4);
      } else if (/^[0-9a-fA-F]{1,4}$/.test(part)) {
        const n = parseInt(part, 16);
        out.push(n >> 8, n & 0xff);
      } else {
        return null;
      }
    }
    return out;
  };
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 16 ? head : null;
  const zeros = 16 - head.length - tail.length;
  return zeros >= 2 ? [...head, ...new Array<number>(zeros).fill(0), ...tail] : null;
}

/**
 * Parses an address or CIDR the way the server does, or returns null. A bare IPv4-mapped IPv6
 * address is the IPv4 address, as on the server.
 */
function parsePrefix(text: string): Prefix | null {
  const [addr, bits, extra] = text.split('/');
  if (extra !== undefined) return null;
  const bytes = addr.includes(':') ? parseIPv6(addr) : parseIPv4(addr);
  if (!bytes) return null;
  if (bits === undefined) {
    const mapped =
      bytes.length === 16 &&
      bytes.slice(0, 10).every((b) => b === 0) &&
      bytes[10] === 0xff &&
      bytes[11] === 0xff;
    return mapped ? { bytes: bytes.slice(12), bits: 32 } : { bytes, bits: bytes.length * 8 };
  }
  if (!/^(0|[1-9]\d{0,2})$/.test(bits) || Number(bits) > bytes.length * 8) return null;
  return { bytes, bits: Number(bits) };
}

function overlaps(a: Prefix, b: Prefix): boolean {
  if (a.bytes.length !== b.bytes.length) return false;
  const bits = Math.min(a.bits, b.bits);
  for (let i = 0; i < bits; i++) {
    const bit = (bytes: number[]) => (bytes[i >> 3] >> (7 - (i & 7))) & 1;
    if (bit(a.bytes) !== bit(b.bytes)) return false;
  }
  return true;
}

/**
 * Tailscale's address ranges. An address entry is matched before the device's identity, so one
 * covering these would give every tailnet device Proxy and take Admin from the admins; the server
 * refuses it.
 */
const TAILNET = [parsePrefix('100.64.0.0/10'), parsePrefix('fd7a:115c:a1e0::/48')].filter(
  (p): p is Prefix => p !== null
);

/** The prefix as the server stores it: IPv4-mapped prefixes as IPv4, host bits cleared. */
function canonical(prefix: Prefix): string {
  let { bytes, bits } = prefix;
  const mapped =
    bytes.length === 16 &&
    bits >= 96 &&
    bytes.slice(0, 10).every((b) => b === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff;
  if (mapped) {
    bytes = bytes.slice(12);
    bits -= 96;
  }
  const masked = bytes.map((b, i) => {
    const keep = Math.min(8, Math.max(0, bits - i * 8));
    return b & (0xff << (8 - keep)) & 0xff;
  });
  return `${masked.join('.')}/${bits}`;
}

/** An address as the server compares it. */
export const canonicalText = (cidr: string) => {
  const prefix = parsePrefix(cidr.trim());
  return prefix ? canonical(prefix) : cidr.trim();
};

/**
 * Checks a new address entry. It may not repeat a listed entry, on or off, compared as the server
 * compares them, so 10.0.0.5/24 repeats 10.0.0.0/24.
 */
export function newAddress(
  cidr: string,
  note: string,
  listed: readonly Pick<DraftAddress, 'address' | 'on'>[]
): Validation<AddressGrant> {
  const value = cidr.trim();
  const prefix = parsePrefix(value);
  if (!prefix) return { ok: false, error: 'address_format', detail: value };
  if (TAILNET.some((t) => overlaps(prefix, t))) {
    return { ok: false, error: 'address_tailnet', detail: value };
  }
  const key = canonical(prefix);
  const same = listed.find(({ address }) => canonicalText(address.cidr) === key);
  if (same) {
    return {
      ok: false,
      error: same.on ? 'address_duplicate' : 'address_switched_off',
      detail: value,
    };
  }
  return { ok: true, update: { cidr: value, note: note.trim() } };
}

/** The steps of Allow, in order: save the grant, close the request, reload the page. */
export interface AllowSteps {
  save: () => Promise<void>;
  close: () => Promise<void>;
  reload: () => Promise<void>;
}

export type AllowOutcome =
  | { kind: 'allowed' }
  | { kind: 'save_failed'; error: unknown }
  | { kind: 'saved_not_closed'; error: unknown };

/**
 * Runs Allow. It saves first, so a failed save leaves the request open to try again. Once the
 * save succeeded the page reloads, even when closing the request failed, because the grant
 * changed.
 */
export async function runAllow(steps: AllowSteps): Promise<AllowOutcome> {
  try {
    await steps.save();
  } catch (error: unknown) {
    return { kind: 'save_failed', error };
  }
  let outcome: AllowOutcome = { kind: 'allowed' };
  try {
    await steps.close();
  } catch (error: unknown) {
    outcome = { kind: 'saved_not_closed', error };
  }
  await steps.reload();
  return outcome;
}
