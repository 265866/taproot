import { describe, expect, test } from 'bun:test';
import {
  cleanDraft,
  draftTime,
  draftWithMove,
  draftWithSettings,
  draftWithWeights,
  loadBoard,
  rebaseDraft,
  savedChanges,
  savedWrites,
  type EditedDraft,
  type LoadedBoard,
} from '../src/features/routing/draft';
import { buildRoutingPlan, moveMember, stepMember } from '../src/features/routing/logic';
import type { AuthFileItem } from '../src/types';

/** `a: 10` is the file `a.json` with priority 10. */
type Ladder = Record<string, number | Partial<AuthFileItem>>;
const read = (ladder: Ladder, routing: Record<string, unknown> = {}): LoadedBoard =>
  loadBoard(
    { routing },
    Object.entries(ladder).map(([name, value]) => ({
      name: `${name}.json`,
      type: 'codex',
      email: `${name}@example.com`,
      authIndex: `index-${name}`,
      weight: 1,
      ...(typeof value === 'number' ? { priority: value } : value),
    }))
  );
const cred = (name: string) => `cred:${name}.json`;
const nameOf = (key: string) => key.slice('cred:'.length, -'.json'.length);
const step = (board: LoadedBoard, draft: EditedDraft, name: string, way: 'up' | 'down') =>
  draftWithMove(board, draft, cred(name), stepMember(draft.tiers, cred(name), way));
const shape = ({ tiers }: EditedDraft) =>
  tiers.map(({ memberKeys }) => memberKeys.map(nameOf).sort().join('+'));
const conflicts = (draft: EditedDraft) =>
  draft.conflicts.map(({ memberKey, reason }) => `${nameOf(memberKey)}: ${reason}`);
const changes = (board: LoadedBoard, draft: EditedDraft) =>
  Object.fromEntries(
    Object.entries(buildRoutingPlan(board, draft).priorities).map(([key, to]) => [nameOf(key), to])
  );

describe('a move is into a tier, whatever its number is', () => {
  const board = read({ a: 10, b: 0, c: 0 });
  const moved = step(board, cleanDraft(board), 'a', 'down');

  test('it follows the tier to its new number', () => {
    const next = read({ a: 10, b: 20, c: 20 });
    const draft = rebaseDraft(board, moved, next);
    expect(shape(draft)).toEqual(['a+b+c']);
    expect(changes(next, draft)).toEqual({ a: 20 });
    expect(conflicts(draft)).toEqual([]);
  });

  test('a tier that fell apart is a conflict, and the move is dropped', () => {
    const next = read({ a: 10, b: 20, c: 0 });
    const draft = rebaseDraft(board, moved, next);
    expect(shape(draft)).toEqual(['b', 'a', 'c']);
    expect(changes(next, draft)).toEqual({});
    expect(conflicts(draft)).toEqual(['a: tier']);
  });

  test('a tier that now stands on the other side of another one is a conflict', () => {
    const before = read({ x: 30, a: 10, b: 0 });
    const draft = step(before, cleanDraft(before), 'a', 'down');
    expect(conflicts(rebaseDraft(before, draft, read({ x: 30, a: 10, b: 40 })))).toEqual([
      'a: tier',
    ]);
  });

  test('a new credential in the tier, or a new tier elsewhere, is none', () => {
    const next = read({ a: 10, b: 0, c: 0, d: 0, e: 50 });
    const draft = rebaseDraft(board, moved, next);
    expect(shape(draft)).toEqual(['e', 'a+b+c+d']);
    expect(conflicts(draft)).toEqual([]);
  });

  test('a tier of its own stays between the same ones', () => {
    const before = read({ a: 20, b: 20, c: 0 });
    const target = { kind: 'gap', index: 1 } as const;
    const tiers = moveMember(cleanDraft(before).tiers, cred('a'), target);
    const draft = draftWithMove(before, cleanDraft(before), cred('a'), tiers);
    const next = read({ a: 60, b: 60, c: 50 });
    expect(shape(rebaseDraft(before, draft, next))).toEqual(['b', 'a', 'c']);
    // No whole number is left between two locked ones.
    const locked = { runtimeOnly: true };
    const tight = read({ a: 20, b: { priority: 20, ...locked }, c: { priority: 0, ...locked } });
    const own = draftWithMove(tight, cleanDraft(tight), cred('a'), tiers);
    const closer = read({ a: 20, b: { priority: 20, ...locked }, c: { priority: 19, ...locked } });
    expect(conflicts(rebaseDraft(tight, own, closer))).toEqual(['a: tier']);
  });
});

describe('a change belongs to one credential', () => {
  const board = read({ a: 10, b: 0, c: 0 });
  const edited = draftWithWeights(step(board, cleanDraft(board), 'a', 'down'), cred('b'), [7]);
  const other = (name: string, facts: Partial<AuthFileItem>): Ladder => ({
    a: 10,
    b: 0,
    c: 0,
    [name]: { priority: name === 'a' ? 10 : 0, ...facts },
  });

  test('another index or account under the file name drops it', () => {
    for (const facts of [
      { authIndex: 'other' },
      { email: 'other@example.com' },
      { account: 'x' },
    ]) {
      const known = read(other('a', { account: 'a' }));
      const draft = rebaseDraft(known, { ...edited }, read(other('a', { account: 'a', ...facts })));
      expect(conflicts(draft)).toEqual(['a: replaced']);
      expect(draft.weights[cred('b')]).toEqual([7]);
    }
  });

  test('a weight goes with it too, and one that is gone says so', () => {
    const next = read({ b: { priority: 0, authIndex: 'other' }, c: 0 });
    const draft = rebaseDraft(board, edited, next);
    expect(conflicts(draft).sort()).toEqual(['a: gone', 'b: replaced']);
    expect(buildRoutingPlan(next, draft).changes).toEqual([]);
  });

  test('a fact that only one of the reads has decides nothing', () => {
    const next = read(other('a', { email: undefined, authIndex: undefined }));
    expect(conflicts(rebaseDraft(board, edited, next))).toEqual([]);
  });

  test('a conflict stays through the next read, until its row is changed again', () => {
    const next = read({ a: 10, b: 20, c: 0 });
    const dropped = rebaseDraft(board, step(board, cleanDraft(board), 'a', 'down'), next);
    const again = rebaseDraft(next, dropped, next);
    expect(conflicts(again)).toEqual(['a: tier']);
    expect(conflicts(step(next, again, 'a', 'down'))).toEqual([]);
  });
});

describe('what the server has taken', () => {
  const board = read({ a: 30, b: 20, c: 10 });
  const both = step(board, step(board, cleanDraft(board), 'a', 'down'), 'c', 'up');

  test('is no longer a change, and the rest still is', () => {
    const wanted = changes(board, both);
    expect(wanted).toEqual({ b: 30, c: 30 });
    const half = read({ a: 30, b: 30, c: 10 });
    const draft = rebaseDraft(board, both, half);
    expect(conflicts(draft)).toEqual([]);
    expect(changes(half, draft)).toEqual({ c: 30 });
    const done = read({ a: 30, b: 30, c: 30 });
    const settled = rebaseDraft(half, draft, done);
    expect(changes(done, settled)).toEqual({});
    expect(settled.edits).toEqual({});
    // From then on, others may change it without a conflict.
    expect(conflicts(rebaseDraft(done, settled, read({ a: 30, b: 5, c: 1 })))).toEqual([]);
  });

  test('is told change by change', () => {
    const plan = buildRoutingPlan(board, both);
    const seen = (next: LoadedBoard) => savedChanges(board, plan, new Set(), next).length;
    expect(seen(board)).toBe(0);
    expect(seen(read({ a: 30, b: 30, c: 10 }))).toBe(1);
    expect(seen(read({ a: 30, b: 30, c: 30 }))).toBe(2);
    expect(seen(read({ a: 30, b: { priority: 30, authIndex: 'other' }, c: 30 }))).toBe(1);
    expect(savedChanges(board, plan, new Set([cred('b')]), null)).toHaveLength(1);
    expect(savedWrites(plan, savedChanges(board, plan, new Set([cred('b')]), null))).toBe(1);
  });
});

test('an agreed loss takes what was there when it was asked, and nothing later', () => {
  const board = read({ a: 30, b: 20, c: 10 }, { retry: { 'request-retry': 1 } });
  let draft = step(board, cleanDraft(board), 'a', 'down');
  draft = draftWithWeights(draft, cred('b'), [7]);
  const askedAt = draftTime();
  draft = step(board, draft, 'c', 'up');
  draft = draftWithSettings(draft, { ...draft.settings, requestRetry: 5 });
  const kept = rebaseDraft(board, draft, board, askedAt);
  expect(shape(kept)).toEqual(['a', 'b+c']);
  expect(kept.weights[cred('b')]).toEqual([1]);
  expect(kept.settings.requestRetry).toBe(5);
  expect(conflicts(kept)).toEqual([]);
  expect(shape(rebaseDraft(board, draft, board, Infinity))).toEqual(['a', 'b', 'c']);
});

test('random boards never break it, and an unchanged board keeps the draft', () => {
  let seed = 11;
  const random = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * n);
  };
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  const some = (): Ladder =>
    Object.fromEntries(
      names
        .filter(() => random(8) > 0)
        .map((name) => [
          name,
          {
            priority: random(9) - 3,
            runtimeOnly: name === 'f',
            ...(random(9) === 0 ? { authIndex: 'other' } : {}),
          },
        ])
    );
  for (let round = 0; round < 3_000; round += 1) {
    const ladder: Ladder = { a: 1, ...some() };
    const board = read(ladder);
    let draft = cleanDraft(board);
    for (let i = 0; i < 3; i += 1) {
      const { key, locked } = board.members[random(board.members.length)];
      if (locked) continue;
      try {
        const way = random(2) ? 'up' : 'down';
        draft = draftWithMove(board, draft, key, stepMember(draft.tiers, key, way));
      } catch {
        // Locked numbers leave no room; the page refuses such a move.
      }
    }
    const same = rebaseDraft(board, draft, read(ladder));
    expect(conflicts(same)).toEqual([]);
    expect(changes(board, same)).toEqual(changes(board, draft));
    const next = read(some());
    const plan = buildRoutingPlan(next, rebaseDraft(board, draft, next));
    // Nobody is moved who was not moved, or stood in or above a tier that somebody chose.
    if (Object.keys(draft.edits).length === 0) expect(plan.changes).toEqual([]);
  }
});
