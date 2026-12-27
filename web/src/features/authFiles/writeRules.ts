import { authFilesApi } from '@/services/api';
import { normalizeOauthModelAlias } from '@/services/api/authFiles';
import type { OAuthModelAliasEntry } from '@/types';
import { isRecord } from '@/utils/helpers';
import { isRefusal } from './answers';

export type RuleOutcome<Rule> =
  | { status: 'saved' }
  /** Somebody else has changed them since the page read them, so nothing was sent. */
  | { status: 'changed'; now: Rule[] }
  /** The server did not say that it was done, and does not show it either. */
  | { status: 'unconfirmed' };

type RuleMap<Rule> = Record<string, Rule[]>;

interface RuleWrite<Rule> {
  provider: string;
  read: () => Promise<RuleMap<Rule>>;
  save: (provider: string, rules: Rule[]) => Promise<unknown>;
  remove: (provider: string) => Promise<unknown>;
  keyOf: (rules: Rule[]) => string;
  /** The rules as the page showed them. */
  seen: Rule[];
  /** The rules once this is written. Without one, the provider goes. */
  wanted: Rule[];
}

/** The API client keeps the server's answer to itself, so a read says whether a write was done. */
async function writeRules<Rule>({
  provider,
  read,
  save,
  remove,
  keyOf,
  seen,
  wanted,
}: RuleWrite<Rule>): Promise<RuleOutcome<Rule>> {
  const now = (await read())[provider];
  if (keyOf(now ?? []) !== keyOf(seen)) {
    return keyOf(now ?? []) === keyOf(wanted)
      ? { status: 'saved' }
      : { status: 'changed', now: now ?? [] };
  }
  if (!now && wanted.length === 0) return { status: 'saved' };
  try {
    await (wanted.length > 0 ? save(provider, wanted) : remove(provider));
  } catch (error: unknown) {
    if (isRefusal(error)) throw error;
  }
  const after = await read().catch(() => null);
  const isDone = after !== null && keyOf(after[provider] ?? []) === keyOf(wanted);
  return { status: isDone ? 'saved' : 'unconfirmed' };
}

/** Whether two lists hold the same aliases. The server may store the fields of one in another order. */
export const aliasesKey = (rules: OAuthModelAliasEntry[]): string =>
  JSON.stringify(normalizeOauthModelAlias({ rules }).rules ?? [], (_, value: unknown) =>
    isRecord(value) ? Object.fromEntries(Object.entries(value).sort()) : value
  );

/** Writes one provider's model aliases, unless they are not as the page showed them. */
export const writeAliases = (
  provider: string,
  seen: OAuthModelAliasEntry[],
  wanted: OAuthModelAliasEntry[]
) =>
  writeRules({
    provider,
    read: authFilesApi.getOauthModelAlias,
    save: authFilesApi.saveOauthModelAlias,
    remove: authFilesApi.deleteOauthModelAlias,
    keyOf: aliasesKey,
    seen,
    wanted,
  });

/** Writes one provider's excluded models, unless they are not as the page showed them. */
export const writeExclusions = (provider: string, seen: string[], wanted: string[]) =>
  writeRules({
    provider,
    read: authFilesApi.getOauthExcludedModels,
    save: authFilesApi.saveOauthExcludedModels,
    remove: authFilesApi.deleteOauthExcludedEntry,
    // A set, in which capitals don't count.
    keyOf: (rules) =>
      JSON.stringify([...new Set(rules.map((rule) => rule.trim().toLowerCase()))].sort()),
    seen,
    wanted,
  });
