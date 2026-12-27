import { authFilesApi } from '@/services/api';
import { taprootApi, type Backup } from '@/services/api/taproot';
import { normalizeAuthIndex } from '@/utils/authIndex';

/** Thrown when the account an item names has no credential file any more. */
export class AccountGoneError extends Error {
  constructor() {
    super('account_gone');
    this.name = 'AccountGoneError';
  }
}

/** Thrown when the server answers without saying that it did what was asked. */
export class UnclearAnswerError extends Error {
  constructor() {
    super('unclear_answer');
    this.name = 'UnclearAnswerError';
  }
}

export interface InlineActionApi {
  listByAuthIndex: (authIndex: string) => Promise<Array<{ name: string; authIndex?: unknown }>>;
  setStatus: (name: string, disabled: boolean, authIndex: string) => Promise<unknown>;
  createBackup: () => Promise<Backup>;
}

const defaultApi: InlineActionApi = {
  listByAuthIndex: async (authIndex) => (await authFilesApi.list({ name: '', authIndex })).files,
  setStatus: (name, disabled, authIndex) => authFilesApi.setStatus(name, disabled, authIndex),
  createBackup: () => taprootApi.createBackup(),
};

/**
 * Enables the account an `enable` item names. The Management API switches a credential by its file
 * name, which the item does not carry, so this finds the file by auth index first, as the
 * Accounts page's switch would.
 */
export async function enableAccount(
  authIndex: string,
  api: InlineActionApi = defaultApi
): Promise<void> {
  const files = await api.listByAuthIndex(authIndex);
  const file = files.find((f) => normalizeAuthIndex(f.authIndex) === authIndex);
  if (!file) throw new AccountGoneError();
  const answer = await api.setStatus(file.name, false, authIndex);
  const { status, disabled } = (answer ?? {}) as { status?: unknown; disabled?: unknown };
  if (status !== 'ok' || disabled !== false) throw new UnclearAnswerError();
}

/** Writes a backup now, as the Backups page's button does. */
export async function backupNow(api: InlineActionApi = defaultApi): Promise<Backup> {
  const backup: Partial<Backup> | null = await api.createBackup();
  const { id, bytes } = backup ?? {};
  if (typeof id !== 'string' || !id.trim() || !Number.isSafeInteger(bytes) || Number(bytes) <= 0) {
    throw new UnclearAnswerError();
  }
  return backup as Backup;
}
