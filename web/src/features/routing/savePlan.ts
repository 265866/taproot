import { authFilesApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { guardConfigConnection } from '@/services/api/configValue';
import { buildRoutingConfigPatch, credentialWrites } from '@/services/api/routing';
import type { RoutingBoard, RoutingPlan } from '@/types/routing';
import { isRecord } from '@/utils/helpers';

export interface SaveResult {
  /** What the server said "ok" to: member keys, and 'settings'. */
  confirmed: ReadonlySet<string>;
  /** The write that failed, after which none was tried: a member key or 'settings'. */
  failed: { key: string; error: unknown } | null;
  /** How many writes were left out after that. */
  skipped: number;
}

/**
 * Writes the credentials one by one and then the configuration once, as `routingApi.applyPlan` does,
 * but keeps what the server answered: only its "ok" says that a write was taken.
 */
export async function savePlan(board: RoutingBoard, plan: RoutingPlan): Promise<SaveResult> {
  const assertConnection = guardConfigConnection();
  const patch = buildRoutingConfigPatch(plan);
  const writes = [
    ...credentialWrites(board, plan).map(({ key, name, fields }) => ({
      key,
      send: () => authFilesApi.patchFields(name, fields),
    })),
    ...(patch ? [{ key: 'settings', send: () => apiClient.patch('/config', patch) }] : []),
  ];
  const confirmed = new Set<string>();
  for (const [index, { key, send }] of writes.entries()) {
    assertConnection();
    try {
      const answer: unknown = await send();
      if (isRecord(answer) && answer.status === 'ok') confirmed.add(key);
    } catch (error: unknown) {
      return { confirmed, failed: { key, error }, skipped: writes.length - index - 1 };
    }
  }
  return { confirmed, failed: null, skipped: 0 };
}
