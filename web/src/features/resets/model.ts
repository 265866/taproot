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

/** True when the choice's end has passed, so the server treats it as Hold. */
export const untilPassed = (choice: ResetChoice, nowMs: number) =>
  choice.until !== null && Date.parse(choice.until) <= nowMs;

/** An account's resets of one kind, which its card shows as one and spends one after another. */
export interface ResetStack {
  key: string;
  account: ResetAccount;
  /** The reset that goes first; the card shows what it gives back and when it expires. */
  grant: ResetGrant;
  /** Every reset in the stack, `grant` included. */
  grants: ResetGrant[];
  /** Resets left across the stack; null when the server didn't say. */
  left: number | null;
}

const endsMs = (grant: ResetGrant) =>
  grant.endsAt === null ? Number.POSITIVE_INFINITY : Date.parse(grant.endsAt);

const usedWhenOut = ({ choice }: ResetGrant, nowMs: number) =>
  choice?.mode === 'use_when_out' && !untilPassed(choice, nowMs);

/**
 * One stack per kind the account can still use, without its spent and expired grants. A reset set to
 * Use when out leads, so a stack never reads Hold while one of its resets may be spent; then one
 * that isn't blocked, then the soonest to expire. A grant of unknown kind is its own stack.
 */
export function resetStacks(account: ResetAccount, nowMs: number): ResetStack[] {
  const byKind = new Map<string, ResetGrant[]>();
  for (const grant of account.grants) {
    if (grant.resetsLeft === 0 || endsMs(grant) <= nowMs) continue;
    const kind = grant.kind === 'other' ? `other/${grant.id}` : grant.kind;
    byKind.set(kind, [...(byKind.get(kind) ?? []), grant]);
  }
  return [...byKind].map(([kind, grants]) => {
    grants.sort(
      (a, b) =>
        Number(usedWhenOut(b, nowMs)) - Number(usedWhenOut(a, nowMs)) ||
        Number(a.blockedReason !== null) - Number(b.blockedReason !== null) ||
        (endsMs(a) < endsMs(b) ? -1 : Number(endsMs(a) > endsMs(b)))
    );
    return {
      key: `${account.authIndex}/${kind}`,
      account,
      grant: grants[0],
      grants,
      left: grants.reduce<number | null>(
        (sum, g) => (sum === null || g.resetsLeft === null ? null : sum + g.resetsLeft),
        0
      ),
    };
  });
}

/** Whether the plan's candidate is one of the stack's resets. */
export const holdsCandidate = (
  stack: ResetStack,
  candidate: { authIndex: string; grantId: string } | null
) =>
  candidate !== null &&
  stack.account.authIndex === candidate.authIndex &&
  stack.grants.some((g) => g.id === candidate.grantId);

/** Every provider stack, the one with the plan's candidate first, then the soonest to expire. */
export function providerStacks(
  provider: ResetProvider,
  candidate: { authIndex: string; grantId: string } | null,
  nowMs: number
): ResetStack[] {
  return provider.accounts
    .flatMap((account) => resetStacks(account, nowMs))
    .sort(
      (a, b) =>
        Number(holdsCandidate(b, candidate)) - Number(holdsCandidate(a, candidate)) ||
        endsMs(a.grant) - endsMs(b.grant)
    );
}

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
