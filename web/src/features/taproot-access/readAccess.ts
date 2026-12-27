import type { TFunction } from 'i18next';
import { hasFields, unreadable } from '@/features/taproot-settings/answers';
import { createTaprootClient, type AccessDevices, type TaprootMe } from '@/services/api/taproot';

const GRANT = {
  id: 'string',
  name: 'string',
  label: 'string',
  proxy: 'boolean',
  admin: 'boolean',
} as const;

/**
 * Whether an answer's lists are all there, with their version. They are written back whole, so what
 * is missing would be lost, and without the version so would what somebody else changed since.
 */
export function isWhole(answer: unknown): boolean {
  const { version, devices, addresses } = (answer ?? {}) as Record<string, unknown>;
  return (
    typeof version === 'string' &&
    version !== '' &&
    Array.isArray(devices) &&
    devices.every((row) => hasFields(row, GRANT)) &&
    Array.isArray(addresses) &&
    addresses.every((row) => hasFields(row, { cidr: 'string', note: 'string' }))
  );
}

/**
 * Reads the Access lists, and refuses an answer that leaves something out. `taprootApi` fills that
 * in with nothing, and then it looks like a list without it.
 */
export function readAccess(t: TFunction): Promise<AccessDevices> {
  const checked = async (...request: Parameters<typeof fetch>) => {
    const response = await fetch(...request);
    if (!response.ok) return response;
    const answer: unknown = await response.clone().json();
    const rows = (answer as Partial<AccessDevices> | null)?.devices;
    const placed = (row: unknown) => hasFields(row, { server: 'boolean', onTailnet: 'boolean' });
    if (!isWhole(answer) || !rows?.every(placed)) throw unreadable(t);
    return response;
  };
  return createTaprootClient(undefined, checked as typeof fetch).accessDevices();
}

/** The viewer, whose own device keeps Admin: without its ID nothing would lock that switch. */
export function checkedMe(me: TaprootMe, t: TFunction): TaprootMe {
  if (!hasFields(me, { via: 'string' }) || (me.via === 'tailnet' && !me.nodeId)) {
    throw unreadable(t);
  }
  return me;
}
