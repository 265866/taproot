/**
 * What somebody did on the routing board, apart from the board itself. The board can be read again at
 * any time, and a draft is then put onto the new one: a move is "this credential into that tier", not
 * a priority, because the tier may have another number by then. Where that is no longer possible, the
 * change is dropped and a conflict says so, for somebody to decide again.
 */

import type { AuthFileItem } from '@/types';
import type {
  RoutingBoard,
  RoutingChange,
  RoutingDraft,
  RoutingMember,
  RoutingPlan,
  RoutingSettings,
  RoutingTier,
} from '@/types/routing';
import { normalizeAuthIndex } from '@/utils/authIndex';
import { buildRoutingBoard } from '@/services/api/routing';
import {
  assignPriorities,
  buildRoutingPlan,
  draftFromBoard,
  RoutingPriorityError,
  tiersFromMembers,
} from './logic';

/** Who a credential file belongs to. Only ever compared: `account` may hold an API key. */
interface Identity {
  index: string;
  account: string;
  email: string;
}

export interface LoadedBoard extends RoutingBoard {
  identities: Readonly<Record<string, Identity>>;
}

export type ConflictReason =
  /** The file holds another account now. */
  | 'replaced'
  /** The tier it was moved to is not that tier any more. */
  | 'tier'
  /** The file is gone. */
  | 'gone';

export interface DraftConflict {
  memberKey: string;
  name: string;
  reason: ConflictReason;
  at: number;
}

export interface EditedDraft extends RoutingDraft {
  /** When each change was made: `move:<member>`, `weight:<member>` or `setting:<field>`. */
  edits: Readonly<Record<string, number>>;
  conflicts: readonly DraftConflict[];
}

let clock = 0;
/** Counts the changes. What was made up to now is at most this. */
export const draftTime = (): number => clock;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function loadBoard(raw: unknown, files: readonly AuthFileItem[]): LoadedBoard {
  return {
    ...buildRoutingBoard(raw, files),
    identities: Object.fromEntries(
      files.map((file) => [
        `cred:${text(file.name)}`,
        {
          index: normalizeAuthIndex(file.authIndex) ?? '',
          account: text(file.account),
          email: (text(file.email) || text(file.projectId)).toLowerCase(),
        },
      ])
    ),
  };
}

/** Whether both boards hold the same credential under `key`. A fact that one lacks decides nothing. */
export function isSameCredential(a: LoadedBoard, b: LoadedBoard, key: string): boolean {
  const [left, right] = [a.identities[key], b.identities[key]];
  if (!left || !right) return false;
  const agrees = (fact: keyof Identity) =>
    !left[fact] || !right[fact] || left[fact] === right[fact];
  return agrees('index') && agrees('account') && agrees('email');
}

export const cleanDraft = (board: RoutingBoard): EditedDraft => ({
  ...draftFromBoard(board),
  edits: {},
  conflicts: [],
});

/** Where a member stands: its tier's members and everyone above. */
const placeOf = (tiers: readonly RoutingTier[], key: string): string => {
  const at = tiers.findIndex((tier) => tier.memberKeys.includes(key));
  if (at < 0) return '';
  const above = tiers.slice(0, at).flatMap((tier) => tier.memberKeys);
  return JSON.stringify([[...tiers[at].memberKeys].sort(), above.sort()]);
};

const withEdit = (draft: EditedDraft, edit: string, memberKey?: string): EditedDraft => {
  clock += 1;
  return {
    ...draft,
    edits: { ...draft.edits, [edit]: clock },
    conflicts: draft.conflicts.filter((conflict) => conflict.memberKey !== memberKey),
  };
};

/** Forgets the moves once they add up to nothing. */
const settleMoves = (board: RoutingBoard, draft: EditedDraft): EditedDraft =>
  Object.keys(buildRoutingPlan(board, draft).priorities).length > 0
    ? draft
    : {
        ...draft,
        edits: Object.fromEntries(
          Object.entries(draft.edits).filter(([edit]) => !edit.startsWith('move:'))
        ),
      };

/** The draft with `key` moved, as `tiers` has it. */
export function draftWithMove(
  board: RoutingBoard,
  draft: EditedDraft,
  key: string,
  tiers: RoutingTier[]
): EditedDraft {
  if (placeOf(tiers, key) === placeOf(draft.tiers, key)) return draft;
  return settleMoves(board, withEdit({ ...draft, tiers }, `move:${key}`, key));
}

export const draftWithWeights = (
  draft: EditedDraft,
  key: string,
  weights: (number | null)[]
): EditedDraft =>
  withEdit({ ...draft, weights: { ...draft.weights, [key]: weights } }, `weight:${key}`, key);

export function draftWithSettings(draft: EditedDraft, settings: RoutingSettings): EditedDraft {
  const fields = (Object.keys(settings) as (keyof RoutingSettings)[]).filter(
    (field) => settings[field] !== draft.settings[field]
  );
  return fields.reduce((next, field) => withEdit(next, `setting:${field}`), { ...draft, settings });
}

export const withoutConflict = (draft: EditedDraft, memberKey: string): EditedDraft => ({
  ...draft,
  conflicts: draft.conflicts.filter((conflict) => conflict.memberKey !== memberKey),
});

const isSubset = (keys: Iterable<string>, of: ReadonlySet<string>) =>
  [...keys].every((key) => of.has(key));
const isSameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && isSubset(a, b);

/**
 * Puts `movers` where the draft has them, or returns null when that place is gone. `others` are the
 * credentials that nobody moved and that both boards have: the tier is the same when these stand in
 * it and above it as before.
 */
function place(
  ladder: readonly RoutingTier[],
  draftTiers: readonly RoutingTier[],
  at: number,
  movers: readonly string[],
  others: ReadonlySet<string>,
  placedAbove: ReadonlySet<string>
): RoutingTier[] | null {
  const ofOthers = (tiers: readonly RoutingTier[]) =>
    new Set(tiers.flatMap((tier) => tier.memberKeys).filter((key) => others.has(key)));
  const peers = ofOthers([draftTiers[at]]);
  const above = ofOthers(draftTiers.slice(0, at));
  const moving = new Set(movers);
  const rest = ladder
    .map((tier) => ({ ...tier, memberKeys: tier.memberKeys.filter((key) => !moving.has(key)) }))
    .filter((tier) => tier.memberKeys.length > 0);

  if (peers.size > 0) {
    const index = rest.findIndex((tier) => tier.memberKeys.some((key) => peers.has(key)));
    if (index < 0 || !isSameSet(ofOthers([rest[index]]), peers)) return null;
    if (!isSameSet(ofOthers(rest.slice(0, index)), above)) return null;
    return rest.map((tier, i) =>
      i === index ? { ...tier, memberKeys: [...tier.memberKeys, ...movers] } : tier
    );
  }

  // A tier of their own, between the ones above and below.
  const isAbove = (key: string) => above.has(key) || placedAbove.has(key);
  const hasBelow = ofOthers(draftTiers.slice(at + 1)).size > 0;
  const index = hasBelow
    ? rest.reduce((last, tier, i) => (tier.memberKeys.some(isAbove) ? i + 1 : last), 0)
    : rest.length;
  if (!isSameSet(ofOthers(rest.slice(0, index)), above)) return null;
  return [
    ...rest.slice(0, index),
    { id: draftTiers[at].id, memberKeys: [...movers] },
    ...rest.slice(index),
  ];
}

/**
 * Carries a draft over to a board that was read again. Changes made up to `discardedAt` are dropped
 * without a word, because their loss was agreed to.
 */
export function rebaseDraft(
  board: LoadedBoard,
  draft: EditedDraft,
  next: LoadedBoard,
  discardedAt = 0
): EditedDraft {
  const isKept = (edit: string) => (draft.edits[edit] ?? 0) > discardedAt;
  const membersBefore = new Map(board.members.map((member) => [member.key, member]));
  const membersNow = new Map(next.members.map((member) => [member.key, member]));
  const conflicts = new Map(
    draft.conflicts
      .filter(({ at }) => at > discardedAt)
      .map((conflict) => [conflict.memberKey, conflict])
  );
  const drop = (memberKey: string, reason: ConflictReason) => {
    clock += 1;
    const name = membersBefore.get(memberKey)?.name ?? '';
    conflicts.set(memberKey, { memberKey, name, reason, at: clock });
  };
  const isStill = (key: string) => isSameCredential(board, next, key);
  const lossOf = (key: string): ConflictReason | null =>
    !membersNow.has(key) ? 'gone' : isStill(key) ? null : 'replaced';

  const edits: Record<string, number> = {};
  const result = draftFromBoard(next);

  for (const [edit, at] of Object.entries(draft.edits)) {
    if (!isKept(edit) || !edit.startsWith('weight:')) continue;
    const key = edit.slice('weight:'.length);
    const loss = lossOf(key);
    if (loss) drop(key, loss);
    else if (draft.weights[key]?.length === membersNow.get(key)!.weights.length) {
      if (draft.weights[key].some((weight, i) => weight !== result.weights[key][i]))
        edits[edit] = at;
      result.weights[key] = draft.weights[key];
    }
  }
  for (const field of Object.keys(next.settings) as (keyof RoutingSettings)[]) {
    const edit = `setting:${field}`;
    if (!isKept(edit)) continue;
    if (draft.settings[field] !== next.settings[field]) edits[edit] = draft.edits[edit];
    Object.assign(result.settings, { [field]: draft.settings[field] });
  }

  const isMoved = (key: string) => draft.edits[`move:${key}`] !== undefined;
  // A save that stopped halfway has written some of the new numbers. Those are no change by others.
  const wanted = buildRoutingPlan(board, draft).priorities;
  const unwritten = next.members.map((member): RoutingMember => {
    const before = membersBefore.get(member.key);
    const isOurs =
      before &&
      isStill(member.key) &&
      (!isMoved(member.key) || isKept(`move:${member.key}`)) &&
      member.priority === wanted[member.key];
    return isOurs ? { ...member, priority: before.priority } : member;
  });
  const others = new Set(
    board.members.map(({ key }) => key).filter((key) => !isMoved(key) && isStill(key))
  );
  let tiers = tiersFromMembers(unwritten);
  const placed = new Set<string>();
  draft.tiers.forEach((tier, at) => {
    const movers = tier.memberKeys.filter((key) => {
      if (!isKept(`move:${key}`)) return false;
      const loss = membersNow.get(key)?.locked ? 'replaced' : lossOf(key);
      if (loss) drop(key, loss);
      return !loss;
    });
    if (movers.length === 0) return;
    // Its place was beside others, of which none is left: they are gone, or their own move is.
    const hadPeers = tier.memberKeys.some((key) =>
      isMoved(key) ? !isKept(`move:${key}`) : !others.has(key)
    );
    const hasPeers = tier.memberKeys.some((key) => others.has(key));
    const tried =
      hadPeers && !hasPeers ? null : place(tiers, draft.tiers, at, movers, others, placed);
    if (!tried || !fits(tried, next.members)) {
      movers.forEach((key) => drop(key, 'tier'));
      return;
    }
    tiers = tried;
    movers.forEach((key) => {
      placed.add(key);
      edits[`move:${key}`] = draft.edits[`move:${key}`];
    });
  });

  const serverTiers = tiersFromMembers(next.members);
  for (const key of placed) {
    if (placeOf(tiers, key) === placeOf(serverTiers, key)) delete edits[`move:${key}`];
  }
  return settleMoves(next, {
    ...result,
    // Without a move left, only what the server says counts.
    tiers: [...placed].some((key) => edits[`move:${key}`] !== undefined) ? tiers : serverTiers,
    edits,
    conflicts: [...conflicts.values()],
  });
}

function fits(tiers: readonly RoutingTier[], members: readonly RoutingMember[]): boolean {
  try {
    assignPriorities(tiers, members);
    return true;
  } catch (error: unknown) {
    if (error instanceof RoutingPriorityError) return false;
    throw error;
  }
}

/** What a review shows. It holds only while this stays the same. */
export const reviewOf = (board: LoadedBoard, plan: RoutingPlan): string =>
  JSON.stringify([
    plan.changes,
    plan.changes.map((change) =>
      change.kind === 'setting' ? null : board.identities[change.memberKey]
    ),
  ]);

/** What a write is named by: its member, or 'settings' for all of them. */
const writeOf = (change: RoutingChange): string =>
  change.kind === 'setting' ? 'settings' : change.memberKey;

/** The changes that were saved: the server said so, or a board read after the save shows them. */
export function savedChanges(
  board: LoadedBoard,
  plan: RoutingPlan,
  confirmed: ReadonlySet<string>,
  next: LoadedBoard | null
): RoutingChange[] {
  const members = new Map(next?.members.map((member) => [member.key, member]));
  return plan.changes.filter((change) => {
    if (confirmed.has(writeOf(change))) return true;
    if (!next) return false;
    if (change.kind === 'setting') return next.settings[change.field] === change.to;
    const member = members.get(change.memberKey);
    if (!member || !isSameCredential(board, next, change.memberKey)) return false;
    return change.kind === 'priority'
      ? member.priority === change.to
      : member.weights[change.index]?.weight === change.to;
  });
}

/** How many of the plan's writes were saved in full. */
export const savedWrites = (plan: RoutingPlan, saved: readonly RoutingChange[]): number =>
  new Set(plan.changes.map(writeOf)).size -
  new Set(plan.changes.filter((change) => !saved.includes(change)).map(writeOf)).size;

/** The board as it is once the server has taken `saved`, for when it cannot be read again. */
export function boardWith(board: LoadedBoard, saved: readonly RoutingChange[]): LoadedBoard {
  const settings = { ...board.settings };
  const members = new Map(
    board.members.map((member) => [
      member.key,
      { ...member, weights: member.weights.map((slot) => ({ ...slot })) },
    ])
  );
  for (const change of saved) {
    if (change.kind === 'setting') Object.assign(settings, { [change.field]: change.to });
    else {
      const member = members.get(change.memberKey);
      if (!member) continue;
      if (change.kind === 'priority') member.priority = change.to;
      else if (member.weights[change.index]) member.weights[change.index].weight = change.to;
    }
  }
  return { ...board, members: [...members.values()], settings };
}
