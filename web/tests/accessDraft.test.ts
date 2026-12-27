/** What stays unsaved on Access after a save, when something was edited while it ran. */
import { expect, test } from 'bun:test';
import {
  changeCount,
  draftAfterSave,
  draftFrom,
  type AccessDraft,
} from '@/features/taproot-access/model/accessModel';
import type { AccessDevices } from '@/services/api/taproot';
import { data } from './fixtures/accessDevices';

const copy = (draft: AccessDraft): AccessDraft => structuredClone(draft);
/** The server's lists once `draft` is saved. */
const saved = (draft: AccessDraft): AccessDevices => ({
  ...data,
  devices: data.devices
    .filter(({ id }) => !draft.forget.includes(id))
    .map((d) => ({ ...d, ...draft.devices[d.id], label: draft.labels[d.id] })),
  addresses: draft.addresses,
});

const submitted = draftFrom(data);
submitted.devices.nBOBCNTRL = { proxy: false, admin: false };

test('nothing is unsaved after a save during which nothing was edited', () => {
  const after = saved(submitted);
  expect(draftAfterSave(submitted, submitted, after)).toEqual(draftFrom(after));
});

test('a switch, a name, and an address edited meanwhile stay unsaved, and nothing else', () => {
  const current = copy(submitted);
  current.devices.nWORKCNTRL = { proxy: true, admin: false };
  current.labels.nWORKCNTRL = 'Desk';
  current.addresses = [...current.addresses, { cidr: '192.0.2.99', note: '' }];
  const after = saved(submitted);
  const next = draftAfterSave(submitted, current, after);
  expect(next.devices.nWORKCNTRL).toEqual({ proxy: true, admin: false });
  expect(next.labels.nWORKCNTRL).toBe('Desk');
  expect(next.devices.nBOBCNTRL).toEqual({ proxy: false, admin: false });
  expect(changeCount(after, next)).toBe(2);
});

test('a saved switch moved again meanwhile is a new change', () => {
  const current = copy(submitted);
  current.devices.nBOBCNTRL = { proxy: true, admin: false };
  const after = saved(submitted);
  expect(changeCount(after, draftAfterSave(submitted, current, after))).toBe(1);
});
