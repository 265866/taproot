/**
 * Automatic reset use (`/taproot/api/v1/resets`): the server's settings, its plan, each provider's
 * accounts with their reset grants and the user's choice for each, and the history of claims.
 * Everything is normalized here, so the page reads one shape: unknown fields are ignored, and a
 * value of the wrong type or outside its range becomes null (or the entry is dropped when it has
 * no identity).
 */

export const RESET_MODES = ['off', 'live'] as const;
export type ResetMode = (typeof RESET_MODES)[number];

export const RESET_PLAN_STATES = [
  'off',
  'idle',
  'waiting',
  'ready',
  'in_flight',
  'paused',
] as const;
export type ResetPlanState = (typeof RESET_PLAN_STATES)[number];

export const RESET_ACCOUNT_STATES = ['serving', 'cooling', 'signed_out', 'disabled'] as const;
export type ResetAccountState = (typeof RESET_ACCOUNT_STATES)[number];

export const RESET_GRANT_KINDS = ['full', 'weekly', 'fable', 'session', 'other'] as const;
export type ResetGrantKind = (typeof RESET_GRANT_KINDS)[number];

export const RESET_CHOICE_MODES = ['hold', 'use_when_out'] as const;
export type ResetChoiceMode = (typeof RESET_CHOICE_MODES)[number];

export const RESET_TRIGGERS = ['auto', 'backstop', 'manual'] as const;
export type ResetTrigger = (typeof RESET_TRIGGERS)[number];

export const RESET_HISTORY_STATES = [
  'pending',
  'unknown',
  'settled',
  'abandoned',
  'simulated',
  'failed',
] as const;
export type ResetHistoryState = (typeof RESET_HISTORY_STATES)[number];

export interface ResetSettings {
  /** Null when the server sent a mode this dashboard does not know. */
  mode: ResetMode | null;
  backstop: boolean;
  marginMinutes: number | null;
  leadMinutes: number | null;
  /** The least share of a week, 0..1, that taproot spends a reset for automatically. */
  minRefill: number | null;
  dailyCap: number | null;
}

/** A `PUT /resets/settings` body: absent fields stay as they are. */
export type ResetSettingsUpdate = Partial<{
  mode: ResetMode;
  backstop: boolean;
  marginMinutes: number;
  leadMinutes: number;
  minRefill: number;
  dailyCap: number;
}>;

export interface ResetPlan {
  state: ResetPlanState | null;
  /** A plain sentence from the server, shown as is. */
  line: string;
  candidate: { authIndex: string; grantId: string } | null;
}

export interface ResetChoice {
  mode: ResetChoiceMode;
  /** After this instant the choice acts as Hold; null for no end. */
  until: string | null;
  /** True when the choice is the kind's default rather than one the user set. */
  default: boolean;
}

export interface ResetGrant {
  id: string;
  label: string;
  kind: ResetGrantKind;
  automatable: boolean;
  resetsLeft: number | null;
  endsAt: string | null;
  usableNow: boolean;
  useRequiresLimit: boolean;
  paused: boolean;
  /** How much of a week it would refill, 0..1. */
  refill: number | null;
  usable: number | null;
  /**
   * It expires before its account is likely to run out in a later week, or the server can't tell.
   * It says nothing about this week.
   */
  atRisk: boolean;
  /** Null when the server sent none or one this dashboard cannot read. */
  choice: ResetChoice | null;
  blockedReason: string | null;
}

export interface ResetAccount {
  authIndex: string;
  label: string;
  email: string;
  state: ResetAccountState | null;
  weekly: { utilization: number; resetsAt: string | null } | null;
  fillHours: number | null;
  read: { at: string | null; error: string | null };
  cooldownUntil: string | null;
  grants: ResetGrant[];
}

export interface ResetProvider {
  provider: string;
  /** Pool burn in accounts (1 = one account's week) per hour. */
  burnPerHour: number | null;
  accounts: ResetAccount[];
}

export interface ResetHistoryEntry {
  id: number;
  at: string | null;
  authIndex: string;
  label: string;
  grantId: string;
  grantLabel: string;
  trigger: ResetTrigger | null;
  /** Only on rows written by taproot 0.10.x, which had a dry-run mode. */
  dryRun: boolean;
  state: ResetHistoryState | null;
  result: string;
  reason: string;
  refill: number | null;
  detail: string;
}

export interface ResetsOverview {
  settings: ResetSettings;
  plan: ResetPlan;
  providers: ResetProvider[];
  history: ResetHistoryEntry[];
  at: string | null;
}

/** A `PUT /resets/choices` body. `default` drops the user's choice for the kind's default. */
export interface ResetChoiceUpdate {
  authIndex: string;
  grantId: string;
  mode: ResetChoiceMode | 'default';
  until: string | null;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);
const flag = (value: unknown) => value === true;
const time = (value: unknown) =>
  typeof value === 'string' && value && !Number.isNaN(Date.parse(value)) ? value : null;
const finite = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const nonNegative = (value: unknown) => {
  const n = finite(value);
  return n !== null && n >= 0 ? n : null;
};
const fraction = (value: unknown) => {
  const n = finite(value);
  return n !== null && n >= 0 && n <= 1 ? n : null;
};
const oneOf = <T extends string>(values: readonly T[], value: unknown): T | null =>
  typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : null;

function normalizeSettings(raw: unknown): ResetSettings {
  const s = record(raw);
  return {
    mode: oneOf(RESET_MODES, s.mode),
    backstop: flag(s.backstop),
    marginMinutes: nonNegative(s.marginMinutes),
    leadMinutes: nonNegative(s.leadMinutes),
    minRefill: fraction(s.minRefill),
    dailyCap: nonNegative(s.dailyCap),
  };
}

function normalizePlan(raw: unknown): ResetPlan {
  const p = record(raw);
  const candidate = record(p.candidate);
  const authIndex = text(candidate.authIndex);
  const grantId = text(candidate.grantId);
  return {
    state: oneOf(RESET_PLAN_STATES, p.state),
    line: text(p.line),
    candidate: authIndex && grantId ? { authIndex, grantId } : null,
  };
}

export function normalizeResetChoice(raw: unknown): ResetChoice | null {
  const c = record(raw);
  const mode = oneOf(RESET_CHOICE_MODES, c.mode);
  if (!mode) return null;
  return { mode, until: time(c.until), default: flag(c.default) };
}

function normalizeGrant(raw: unknown): ResetGrant | null {
  const g = record(raw);
  const id = text(g.id);
  if (!id) return null;
  const left = nonNegative(g.resetsLeft);
  return {
    id,
    label: text(g.label),
    kind: oneOf(RESET_GRANT_KINDS, g.kind) ?? 'other',
    automatable: flag(g.automatable),
    resetsLeft: left === null ? null : Math.floor(left),
    endsAt: time(g.endsAt),
    usableNow: flag(g.usableNow),
    useRequiresLimit: flag(g.useRequiresLimit),
    paused: flag(g.paused),
    refill: fraction(g.refill),
    usable: fraction(g.usable),
    atRisk: flag(g.atRisk),
    choice: normalizeResetChoice(g.choice),
    blockedReason: textOrNull(g.blockedReason),
  };
}

function normalizeAccount(raw: unknown): ResetAccount | null {
  const a = record(raw);
  const authIndex = text(a.authIndex);
  if (!authIndex) return null;
  const weekly = record(a.weekly);
  // A reading past the limit still means the week is used up.
  const used = nonNegative(weekly.utilization);
  const utilization = used === null ? null : Math.min(used, 1);
  const read = record(a.read);
  const grants: ResetGrant[] = [];
  const seen = new Set<string>();
  for (const item of list(a.grants)) {
    const grant = normalizeGrant(item);
    if (grant && !seen.has(grant.id)) {
      seen.add(grant.id);
      grants.push(grant);
    }
  }
  return {
    authIndex,
    label: text(a.label),
    email: text(a.email),
    state: oneOf(RESET_ACCOUNT_STATES, a.state),
    weekly: utilization === null ? null : { utilization, resetsAt: time(weekly.resetsAt) },
    fillHours: nonNegative(a.fillHours),
    read: { at: time(read.at), error: textOrNull(read.error) },
    cooldownUntil: time(a.cooldownUntil),
    grants,
  };
}

/** Provider keys name DOM IDs and catalog keys, so only identifier-like ones are kept. */
const PROVIDER_RE = /^[a-z0-9_-]{1,32}$/;

function normalizeProvider(raw: unknown): ResetProvider | null {
  const p = record(raw);
  const provider = text(p.provider).trim().toLowerCase();
  if (!PROVIDER_RE.test(provider)) return null;
  const accounts: ResetAccount[] = [];
  const seen = new Set<string>();
  for (const item of list(p.accounts)) {
    const account = normalizeAccount(item);
    if (account && !seen.has(account.authIndex)) {
      seen.add(account.authIndex);
      accounts.push(account);
    }
  }
  return { provider, burnPerHour: nonNegative(p.burnPerHour), accounts };
}

function normalizeHistoryEntry(raw: unknown): ResetHistoryEntry | null {
  const h = record(raw);
  const id = finite(h.id);
  if (id === null) return null;
  return {
    id,
    at: time(h.at),
    authIndex: text(h.authIndex),
    label: text(h.label),
    grantId: text(h.grantId),
    grantLabel: text(h.grantLabel),
    trigger: oneOf(RESET_TRIGGERS, h.trigger),
    dryRun: flag(h.dryRun),
    state: oneOf(RESET_HISTORY_STATES, h.state),
    result: text(h.result),
    reason: text(h.reason),
    refill: fraction(h.refill),
    detail: text(h.detail),
  };
}

export function normalizeResetSettings(raw: unknown): ResetSettings {
  return normalizeSettings(record(raw).settings);
}

export function normalizeResetsOverview(raw: unknown): ResetsOverview {
  const body = record(raw);
  const providers: ResetProvider[] = [];
  const seen = new Set<string>();
  for (const item of list(body.providers)) {
    const provider = normalizeProvider(item);
    if (provider && !seen.has(provider.provider)) {
      seen.add(provider.provider);
      providers.push(provider);
    }
  }
  return {
    settings: normalizeSettings(body.settings),
    plan: normalizePlan(body.plan),
    providers,
    history: list(body.history)
      .map(normalizeHistoryEntry)
      .filter((entry): entry is ResetHistoryEntry => entry !== null),
    at: time(body.at),
  };
}

/** How long a Use when out choice lasts before it acts as Hold. */
export const RESET_UNTIL_CHOICES = ['none', '6h', '24h', '3d'] as const;
export type ResetUntilChoice = (typeof RESET_UNTIL_CHOICES)[number];

const UNTIL_HOURS: Record<Exclude<ResetUntilChoice, 'none'>, number> = {
  '6h': 6,
  '24h': 24,
  '3d': 72,
};

/** The `until` to send for a choice made at `nowMs`: RFC 3339 UTC, whole seconds, or null. */
export function untilFromChoice(choice: ResetUntilChoice, nowMs: number): string | null {
  if (choice === 'none') return null;
  const at = Math.floor(nowMs / 1000) * 1000 + UNTIL_HOURS[choice] * 3_600_000;
  return new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
