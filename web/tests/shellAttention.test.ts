import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import '@/i18n';
import { claimPageFreshness, usePageFreshnessStore } from '@/hooks/usePageFreshness';
import { DEMO_ATTENTION } from '@/stores/demoAttention';
import { navBadge } from '@/components/layout/navigation';
import {
  ATTENTION_TITLE_DOT,
  applyDocumentTitle,
  titleWithAttention,
  useAttentionStore,
} from '@/stores/useAttentionStore';
import { displayVersion } from '@/utils/appVersion';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
afterEach(() => useAttentionStore.getState().clearAttention());

describe('the tab title dot', () => {
  test('marks the title while something needs the user', () => {
    expect(titleWithAttention('Dashboard · Taproot', 3)).toBe('● Dashboard · Taproot');
    expect(titleWithAttention('Dashboard · Taproot', 1)).toBe(
      `${ATTENTION_TITLE_DOT}Dashboard · Taproot`
    );
  });

  test('leaves it bare when nothing does, and never doubles the dot', () => {
    expect(titleWithAttention('Usage · Taproot', 0)).toBe('Usage · Taproot');
    expect(titleWithAttention('● Usage · Taproot', 0)).toBe('Usage · Taproot');
    expect(titleWithAttention('● Usage · Taproot', 2)).toBe('● Usage · Taproot');
  });

  test('sets document.title', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const fake = { title: '' };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: fake });
    try {
      applyDocumentTitle('Access · Taproot', 1);
      expect(fake.title).toBe('● Access · Taproot');
      applyDocumentTitle('Access · Taproot', 0);
      expect(fake.title).toBe('Access · Taproot');
    } finally {
      if (original) Object.defineProperty(globalThis, 'document', original);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });

  test('the shell titles every page through it', () => {
    expect(read('src/components/layout/MainLayout.tsx')).toContain(
      'applyDocumentTitle(documentTitle, attentionCount);'
    );
  });
});

describe('the attention store', () => {
  test('starts empty, so no badge or dot shows without a data source', () => {
    expect(useAttentionStore.getState().count).toBe(0);
    expect(useAttentionStore.getState().badges).toEqual({});
  });

  test('takes a snapshot from its setter and clears back to empty', () => {
    useAttentionStore.getState().setAttention(DEMO_ATTENTION);
    expect(useAttentionStore.getState().count).toBe(3);
    expect(useAttentionStore.getState().badges.accounts?.count).toBe(1);
    useAttentionStore.getState().setAttention({ badges: {}, count: -2 });
    expect(useAttentionStore.getState().count).toBe(0);
    useAttentionStore.getState().setAttention(DEMO_ATTENTION);
    useAttentionStore.getState().clearAttention();
    expect(useAttentionStore.getState().badges).toEqual({});
  });

  test('the sample loads only in development builds', () => {
    const main = read('src/main.tsx');
    expect(main).toContain(
      "if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo-attention'))"
    );
  });
});

// `appFrameDom.test.ts` draws the sidebar with them.
describe('sidebar badges', () => {
  test('are a count, or "!" without one, in the color of what they are about', () => {
    const { badges } = DEMO_ATTENTION;
    expect(navBadge(badges.accounts)).toMatchObject({ kind: 'count', count: 1, tone: 'danger' });
    expect(navBadge(badges.backups)).toMatchObject({ kind: 'alert', tone: 'warning' });
    expect(navBadge(undefined)).toBeUndefined();
  });
});

describe('page freshness', () => {
  afterEach(() =>
    usePageFreshnessStore.setState({ updatedAt: null, intervalMs: null, owner: null })
  );

  test('a page claims the stamp and clears it when it leaves', () => {
    const release = claimPageFreshness(Symbol('a'), { updatedAt: 1000, intervalMs: 30_000 });
    expect(usePageFreshnessStore.getState()).toMatchObject({ updatedAt: 1000, intervalMs: 30_000 });
    release();
    expect(usePageFreshnessStore.getState()).toMatchObject({ updatedAt: null, intervalMs: null });
  });

  test("a page that left does not clear the next page's stamp", () => {
    const releaseA = claimPageFreshness(Symbol('a'), { updatedAt: 1000, intervalMs: null });
    claimPageFreshness(Symbol('b'), { updatedAt: 2000, intervalMs: 30_000 });
    releaseA();
    expect(usePageFreshnessStore.getState()).toMatchObject({ updatedAt: 2000, intervalMs: 30_000 });
  });
});

describe('displayVersion', () => {
  test('drops the tag prefix and the leading v', () => {
    expect(displayVersion('taproot-v0.4.0')).toBe('0.4.0');
    expect(displayVersion('v0.4.0')).toBe('0.4.0');
    expect(displayVersion('0.4.0')).toBe('0.4.0');
    expect(displayVersion('taproot-v0.4.0-3-gabc1234')).toBe('0.4.0-3-gabc1234');
    expect(displayVersion('')).toBe('dev');
    expect(displayVersion('dev')).toBe('dev');
  });
});
