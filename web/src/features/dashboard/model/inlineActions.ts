import { isRefusal } from '@/features/authFiles/answers';
import { readCredentials } from '@/features/authFiles/readCredentials';
import { authFilesApi } from '@/services/api';
import { taprootApi, type Backup } from '@/services/api/taproot';
import type { AuthFileItem } from '@/types';
import { normalizeAuthIndex } from '@/utils/authIndex';

/** Thrown when the account an item names has no credential file any more. */
export class AccountGoneError extends Error {
  constructor() {
    super('account_gone');
    this.name = 'AccountGoneError';
  }
}

/** Thrown when another account has taken the place of the one an item names. */
export class AccountReplacedError extends Error {
  constructor() {
    super('account_replaced');
    this.name = 'AccountReplacedError';
  }
}

/** Thrown when the server answers without saying that it did what was asked. */
export class UnclearAnswerError extends Error {
  constructor() {
    super('unclear_answer');
    this.name = 'UnclearAnswerError';
  }
}

type ListedAccount = Pick<AuthFileItem, 'name' | 'authIndex' | 'email'> & { label?: unknown };

export interface InlineActionApi {
  listAccounts: () => Promise<ListedAccount[]>;
  setStatus: (name: string, disabled: boolean, authIndex: string) => Promise<unknown>;
  createBackup: () => Promise<Backup>;
}

/** Without an answer to a write nobody knows whether it was done. */
const sent = async <T>(answer: Promise<T>): Promise<T> => {
  try {
    return await answer;
  } catch (error: unknown) {
    throw isRefusal(error) ? error : new UnclearAnswerError();
  }
};

const defaultApi: InlineActionApi = {
  listAccounts: readCredentials,
  setStatus: (name, disabled, authIndex) => authFilesApi.setStatus(name, disabled, authIndex),
  createBackup: () => taprootApi.createBackup(),
};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** What the server calls an account in an item: `Name` and `labelFor` in internal/taproot/status/accounts.go. */
const nameOf = (file: ListedAccount) =>
  text(file.email) ||
  text(file.label) ||
  file.name.replace(/^.*[/\\]/, '').replace(/\.[^.]*$/, '') ||
  text(file.authIndex);

/**
 * Enables the account an `enable` item names. The Management API switches a credential by its file
 * name, which the item does not carry, so this finds the file by auth index first. Another
 * account's file under the same name has the same index, so the name in the item has to fit too.
 */
export async function enableAccount(
  { title, authIndex }: { title: string; authIndex: string },
  api: InlineActionApi = defaultApi
): Promise<void> {
  const files = await api.listAccounts();
  const file = files.find((f) => normalizeAuthIndex(f.authIndex) === authIndex);
  if (!file) throw new AccountGoneError();
  if (!title.includes(`: ${nameOf(file)} is `)) throw new AccountReplacedError();
  const answer = await sent(api.setStatus(file.name, false, authIndex));
  const { status, disabled } = (answer ?? {}) as { status?: unknown; disabled?: unknown };
  if (status !== 'ok' || disabled !== false) throw new UnclearAnswerError();
}

/** Writes a backup now, as the Backups page's button does. */
export async function backupNow(api: InlineActionApi = defaultApi): Promise<Backup> {
  const backup: Partial<Backup> | null = await sent(api.createBackup());
  const { id, bytes } = backup ?? {};
  if (typeof id !== 'string' || !id.trim() || !Number.isSafeInteger(bytes) || Number(bytes) <= 0) {
    throw new UnclearAnswerError();
  }
  return backup as Backup;
}
