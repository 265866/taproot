import type { TFunction } from 'i18next';
import { formatRelativeInstant } from '@/utils/quota/relativeTime';
import type {
  ResetAccount,
  ResetChoice,
  ResetGrant,
  ResetProvider,
  ResetSettings,
  ResetSettingsUpdate,
} from '@/services/api/resets';

const absoluteFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** An instant as "in 3 days" beside "Dec 11, 9:00 AM"; null when it is missing or unreadable. */
export function formatWhen(
  at: string | null,
  nowMs: number
): { relative: string; absolute: string } | null {
  const ms = at ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(ms)) return null;
  return { relative: formatRelativeInstant(ms, nowMs, 'en'), absolute: absoluteFormat.format(ms) };
}

/** A 0..1 share as a whole percent, such as "42%". */
export const formatPercent = (share: number) => `${Math.round(share * 100)}%`;

/** The provider tab to show: the chosen one while the server still lists it, else the first. */
export function selectedProvider(providers: ResetProvider[], chosen: string | null) {
  return providers.find((p) => p.provider === chosen) ?? providers[0] ?? null;
}

/** A grant the page shows, with how many of the account's other grants wait behind it. */
export interface ShownGrant {
  account: ResetAccount;
  grant: ResetGrant;
  queued: number;
}

const expired = (grant: ResetGrant, nowMs: number) =>
  grant.endsAt !== null && Date.parse(grant.endsAt) <= nowMs;

/**
 * The grants worth showing: a spent or expired grant can never be used, and while Anthropic names
 * a next grant, the others wait behind it, so only the next one shows and counts them. Grants that
 * are blocked for now (a cooldown, the daily cap) still show, with the reason.
 */
export function shownGrants(account: ResetAccount, nowMs: number): ShownGrant[] {
  const live = account.grants.filter((g) => g.resetsLeft !== 0 && !expired(g, nowMs));
  const next = live.filter((g) => g.next);
  if (next.length === 0) return live.map((grant) => ({ account, grant, queued: 0 }));
  return next.map((grant) => ({ account, grant, queued: live.length - next.length }));
}

/**
 * Every provider grant worth showing, the plan's candidate first, then the soonest to expire.
 */
export function shownProviderGrants(
  provider: ResetProvider,
  candidate: { authIndex: string; grantId: string } | null,
  nowMs: number
): ShownGrant[] {
  const isCandidate = (s: ShownGrant) =>
    candidate !== null &&
    s.account.authIndex === candidate.authIndex &&
    s.grant.id === candidate.grantId;
  const ends = (s: ShownGrant) =>
    s.grant.endsAt === null ? Number.POSITIVE_INFINITY : Date.parse(s.grant.endsAt);
  return provider.accounts
    .flatMap((account) => shownGrants(account, nowMs))
    .sort((a, b) => Number(isCandidate(b)) - Number(isCandidate(a)) || ends(a) - ends(b));
}

/** True when the choice's end has passed, so the server treats it as Hold. */
export const untilPassed = (choice: ResetChoice, nowMs: number) =>
  choice.until !== null && Date.parse(choice.until) <= nowMs;

/** The grant's display name: its own label, else its kind's name key. */
export const grantName = (grant: Pick<ResetGrant, 'label' | 'kind'>, kindName: string) =>
  grant.label.trim() || kindName;

/** What the Advanced form edits, in the units it shows: minutes, minutes, percent, count. */
export interface SettingsDraft {
  marginMinutes: string;
  leadMinutes: string;
  minRefillPercent: string;
  dailyCap: string;
}

const draftValue = (value: number | null) => (value === null ? '' : String(value));

export function settingsDraft(settings: ResetSettings): SettingsDraft {
  return {
    marginMinutes: draftValue(settings.marginMinutes),
    leadMinutes: draftValue(settings.leadMinutes),
    minRefillPercent:
      settings.minRefill === null ? '' : String(Math.round(settings.minRefill * 1000) / 10),
    dailyCap: draftValue(settings.dailyCap),
  };
}

/** Each field's range, in the units the form shows; the server holds the same limits. */
export const SETTINGS_LIMITS = {
  marginMinutes: { key: 'marginMinutes', min: 0, max: 720, integer: true, scale: 1 },
  leadMinutes: { key: 'leadMinutes', min: 1, max: 60, integer: true, scale: 1 },
  minRefillPercent: { key: 'minRefill', min: 0, max: 100, integer: false, scale: 100 },
  dailyCap: { key: 'dailyCap', min: 0, max: 10, integer: true, scale: 1 },
} as const satisfies Record<
  keyof SettingsDraft,
  { key: keyof ResetSettingsUpdate; min: number; max: number; integer: boolean; scale: number }
>;

/**
 * The `PUT /resets/settings` body for a draft: only the fields that differ from the saved
 * settings. Returns the first field outside its range instead. A field left blank while the
 * server reported no value is skipped.
 */
export function settingsUpdate(
  saved: ResetSettings,
  draft: SettingsDraft
): { update: ResetSettingsUpdate } | { invalid: keyof SettingsDraft } {
  const update: ResetSettingsUpdate = {};
  for (const field of Object.keys(SETTINGS_LIMITS) as (keyof SettingsDraft)[]) {
    const { key, min, max, integer, scale } = SETTINGS_LIMITS[field];
    const raw = draft[field].trim();
    if (raw === '' && saved[key] === null) continue;
    const value = Number(raw);
    if (
      raw === '' ||
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isInteger(value))
    )
      return { invalid: field };
    const next = value / scale;
    if (saved[key] === null || Math.abs(next - saved[key]) > 1e-9) update[key] = next;
  }
  return { update };
}

/** The account's name as the page shows it, before masking. */
export const accountName = (
  account: Pick<ResetAccount, 'label' | 'email' | 'authIndex'>,
  t: TFunction
) =>
  account.label || account.email || t('resets.account.unnamed', { authIndex: account.authIndex });
