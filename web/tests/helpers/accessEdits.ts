/** Edits on the Access page's draft, made the way its switches and fields make them. */
import {
  draftFrom,
  draftPermissions,
  setAddress,
  setForget,
  setLabel,
  setPermission,
  type AccessDraft,
  type Permissions,
} from '@/features/taproot-access/model/accessModel';
import type { AccessDevices } from '@/services/api/taproot';

export function accessEdits(lists: AccessDevices, start: AccessDraft = draftFrom()) {
  const device = (id: string) => {
    const found = lists.devices.find((d) => d.id === id);
    if (!found) throw new Error(`no device ${id}`);
    return found;
  };
  const edits = {
    draft: start,
    /** Moves both switches of a device to these positions. */
    set(id: string, to: Permissions) {
      for (const key of ['proxy', 'admin'] as const) {
        if (draftPermissions(device(id), edits.draft)[key] === to[key]) continue;
        edits.draft = setPermission(edits.draft, device(id), key, to[key]);
      }
    },
    rename(id: string, to: string) {
      edits.draft = setLabel(edits.draft, device(id), to);
    },
    forget(id: string) {
      edits.draft = setForget(edits.draft, id, true);
    },
    address(cidr: string, on: boolean, note = '') {
      const saved = lists.addresses.find((a) => a.cidr === cidr);
      edits.draft = setAddress(edits.draft, lists.addresses, saved ?? { cidr, note }, on);
    },
  };
  return edits;
}
