import { authFilesApi } from '@/services/api/authFiles';
import type { AuthFileItem } from '@/types';
import { normalizeProviderKey } from './constants';

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/**
 * What a file, a row or a question means by an account. The server's index comes from the file's
 * name and type alone, so another account's file under the same name has the same index, and only
 * the address or key inside tells them apart. `account` can be a secret; it is compared, not shown.
 */
const identityOf = (file: AuthFileItem): string =>
  JSON.stringify([
    file.name,
    normalizeProviderKey(String(file.type ?? file.provider ?? '')),
    String(file.authIndex ?? '').trim(),
    text(file.email).toLowerCase(),
    text(file.account),
  ]);

/** Whether a credential is still the account that was named. */
export const isSameAccount = (asked: AuthFileItem, now: AuthFileItem): boolean =>
  identityOf(asked) === identityOf(now);

/** Whether an account that was named is still in the list. */
export const isStillListed = (asked: AuthFileItem, now: AuthFileItem[]): boolean =>
  now.some((file) => isSameAccount(asked, file));

/** Whether the files with these accounts' names hold exactly these accounts. A delete takes the whole file. */
export const holdsSameAccounts = (asked: AuthFileItem[], now: AuthFileItem[]): boolean => {
  const names = new Set(asked.map((file) => file.name));
  const held = now.filter((file) => names.has(file.name)).map(identityOf);
  return JSON.stringify(held.sort()) === JSON.stringify(asked.map(identityOf).sort());
};

/** Reads the list right before a write to one account, and says whether it is still that account. */
export const readIsSameAccount = async (asked: AuthFileItem): Promise<boolean> =>
  isStillListed(asked, (await authFilesApi.list()).files);
