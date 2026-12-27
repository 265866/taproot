/** Renders the Dashboard for fixed reads as static markup, and checks the chart's compiled styles. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { compileString } from 'sass';
import '@/i18n';
import {
  normalizeAttention,
  normalizeClientRequests,
  normalizePools,
  normalizeRequestSummary,
  normalizeStatus,
} from '@/services/api/taprootStatus';
import type { DashboardReads } from '@/features/dashboard/hooks/useDashboardData';
import { windowRange, type DashboardWindow } from '@/features/dashboard/model/window';
import { DashboardView } from '@/features/dashboard/DashboardPage';
import { COMPACT_WIDTH } from '@/features/dashboard/components/TrafficChart';
import { THEMES, contrast, mustColor, over } from './helpers/themeTokens';
import { withApp } from './helpers/withApp';

const SRC = join(import.meta.dir, '../src');
type DashboardViewProps = Parameters<typeof DashboardView>[0];

const NOW = Date.parse('2026-11-10T12:34:56Z');
const HEADLINE = 'Serving normally';
const SUMMARY = normalizeRequestSummary({
  totals: { requests: 4517, failed: 5, failureRate: 5 / 4517, retries: 37, costUSD: 20.91 },
  buckets: [],
});
const reads = (over: Partial<DashboardReads> = {}): DashboardReads => ({
  status: { data: normalizeStatus({ state: 'normal', headline: HEADLINE }), error: null },
  pools: {
    data: normalizePools({ pools: [{ provider: 'claude', totalAccounts: 2 }] }),
    error: null,
  },
  summary: { data: { range: windowRange('24h', NOW), summary: SUMMARY }, error: null },
  failures: { data: [], error: null },
  anyRequest: { data: true, error: null },
  access: { data: null, error: null },
  updatedAt: NOW,
  checkedAt: NOW,
  ...over,
});

const CALM = {
  data: normalizeAttention({ items: [], counts: { total: 0 } }),
  error: null,
};

const render = (
  data: DashboardReads,
  {
    timeWindow = '24h',
    railBeside = true,
    attention = CALM,
  }: {
    timeWindow?: DashboardWindow;
    railBeside?: boolean;
    attention?: DashboardViewProps['attention'];
  } = {}
) =>
  renderToStaticMarkup(
    withApp(
      createElement(DashboardView, {
        timeWindow,
        setWindow: () => {},
        reads: data,
        attention,
        loggingToFile: true,
        railBeside,
        baseUrl: 'http://server:8317',
        hint: null,
        onRetry: () => {},
        onChanged: () => {},
      })
    )
  );

const count = (html: string, text: string) => html.split(text).length - 1;

test('no state shows the key of a text instead of the text', () => {
  const nothing = { data: null, error: null };
  const pages = [
    render(reads()),
    render(reads({ anyRequest: { data: false, error: null } })),
    render(reads({ status: nothing, pools: nothing }), { attention: nothing }),
    ...(['1h', '7d', '30d'] as const).map((timeWindow) => render(reads(), { timeWindow })),
  ];
  for (const html of pages) {
    const words = html.replace(/<[^>]*>/g, ' ');
    expect(words.match(/\b(dashboard|common|console|pergola)\.[a-z][\w.]*/g)).toBeNull();
  }
  expect(pages[0]).toContain('problems show up here');
});

describe('the verdict', () => {
  const headings = (html: string) => [...html.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => m[1]);

  test("is the page's one main heading, above the rail and the numbers", () => {
    const html = render(reads());
    expect(headings(html)).toEqual([HEADLINE]);
    expect(html.indexOf(HEADLINE)).toBeLessThan(html.indexOf('Needs you'));
    expect(html.indexOf('Needs you')).toBeLessThan(html.indexOf('Median latency'));
  });

  test('keeps a heading while it loads, when it failed, and for an answer that says nothing', () => {
    const empty = { data: null, error: null };
    expect(headings(render(reads({ status: empty })))).toEqual(['Checking the server…']);
    const failed = render(reads({ status: { data: null, error: 'status down' } }));
    expect(headings(failed)).toEqual(['Status unknown']);
    expect(count(failed, 'status down')).toBe(1);
    const blank = { data: normalizeStatus({}), error: null };
    expect(headings(render(reads({ status: blank })))).toEqual(['Status unknown']);
  });
});

describe('switching the window', () => {
  test("no section shows the old window's numbers while the new window loads", () => {
    const loaded = render(reads(), { timeWindow: '24h' });
    expect(loaded).toContain('4,517');
    expect(loaded).toContain('5 in 24h');

    const switching = render(reads(), { timeWindow: '7d' });
    expect(switching).not.toContain('4,517');
    expect(switching).not.toContain('in 24h');
    expect(switching).not.toContain('in 7d');
    // The tiles and the chart show their loading states instead.
    expect(switching).toContain('aria-busy="true"');
  });

  test('a failed read for the window keeps its numbers, marked stale', () => {
    const html = render(reads({ summary: { ...reads().summary, error: 'slow disk' } }));
    expect(html).toContain('4,517');
    // Beside the window, over the chart, and over the two top lists.
    expect(count(html, '>Stale<')).toBe(4);
  });
});

describe('the window caption', () => {
  const withFirst = (firstRequestAt: string | null, timeWindow: DashboardWindow) =>
    reads({
      summary: {
        data: {
          range: windowRange(timeWindow, NOW),
          summary: normalizeRequestSummary({ ...SUMMARY, firstRequestAt }),
        },
        error: null,
      },
    });

  test('a window that starts before the first client request says when counting began', () => {
    // Upgraded from 0.4 two days before NOW: the 30-day window reaches back past it.
    const upgraded = new Date(NOW - 2 * 24 * 3_600_000).toISOString();
    const html = render(withFirst(upgraded, '30d'), { timeWindow: '30d' });
    expect(html).toContain('Counting since ');
    expect(html).not.toContain(' – ');
  });

  test('a window inside the record shows its range', () => {
    const longAgo = new Date(NOW - 90 * 24 * 3_600_000).toISOString();
    const html = render(withFirst(longAgo, '30d'), { timeWindow: '30d' });
    expect(html).not.toContain('Counting since');
    expect(html).toContain(' – ');
    expect(html).toContain('local time');
  });

  test('a server with no client request yet says so', () => {
    const html = render(withFirst(null, '24h'));
    expect(html).toContain('No client requests recorded yet');
  });
});

describe('Pools', () => {
  test("each provider's name opens Accounts on its tab", () => {
    const html = render(
      reads({
        pools: {
          data: normalizePools({
            pools: [
              { provider: 'claude', totalAccounts: 2 },
              { provider: 'codex', totalAccounts: 1 },
            ],
          }),
          error: null,
        },
      })
    );
    expect(html).toMatch(
      /<h3[^>]*><a[^>]*href="\/accounts\?provider=claude"[^>]*>Claude<\/a><\/h3>/
    );
    expect(html).toMatch(/<h3[^>]*><a[^>]*href="\/accounts\?provider=codex"[^>]*>Codex<\/a><\/h3>/);
    expect(html).toContain('aria-label="Open Claude accounts"');
  });

  test('an empty pool links to its tab too, where the account is added', () => {
    const html = render(reads({ pools: { data: normalizePools({ pools: [] }), error: null } }));
    expect(html).toContain('href="/accounts?provider=claude"');
    expect(html).toContain('href="/accounts?provider=codex"');
  });
});

describe('first run', () => {
  const fresh = reads({
    pools: { data: normalizePools({ pools: [] }), error: null },
    anyRequest: { data: false, error: null },
  });

  test('on a phone, the checklist comes before the empty Needs you and pools', () => {
    const html = render(fresh, { railBeside: false });
    expect(html).not.toContain('pg-page-rail');
    expect(html).toMatch(/<h1[^>]*>Set up taproot<\/h1>/);
    const checklist = html.indexOf('Set up taproot');
    expect(checklist).toBeGreaterThan(-1);
    expect(html.indexOf('Needs you')).toBeGreaterThan(checklist);
    expect(html.indexOf('Pools')).toBeGreaterThan(checklist);
  });

  test('beside the page, the rail stays in its column', () => {
    const html = render(fresh, { railBeside: true });
    expect(html).toContain('pg-page-rail');
    expect(html.indexOf('Needs you')).toBeLessThan(html.indexOf('Add an account'));
    expect(html).toContain('Nothing needs you yet');
  });

  test('an upgraded server that has served shows the Dashboard, not the checklist', () => {
    const html = render(reads({ failures: { data: [], error: null } }));
    expect(html).not.toContain('Set up taproot');
  });
});

const compile = (file: string) =>
  compileString(`@use "@/styles/variables.scss" as *;\n${readFileSync(join(SRC, file), 'utf8')}`, {
    url: new URL(`file://${join(SRC, file)}`),
    importers: [
      {
        findFileUrl: (url) =>
          url.startsWith('@/') ? new URL(`file://${join(SRC, url.slice(2))}`) : null,
      },
    ],
    logger: { warn: () => undefined },
  }).css;

/** The body of the first rule for `selector`, optionally inside the at-rule that starts `within`. */
const ruleBody = (css: string, selector: string, within?: string) => {
  const from = within ? css.indexOf(within) : 0;
  if (from < 0) return null;
  const at = css.indexOf(`${selector} {`, from);
  return at < 0 ? null : css.slice(at, css.indexOf('}', at));
};

describe('the traffic chart styles', () => {
  const css = compile('features/dashboard/components/TrafficChart.module.scss');

  test('the plot turns compact by its own width, as the chart does, never by the viewport', () => {
    const compact = ruleBody(css, '.plot', `@container (width < ${COMPACT_WIDTH}px)`);
    expect(compact).toContain('min-height: 170px');
    expect(css).not.toMatch(/@media[^{]*\{\s*\.plot \{/);
  });

  test('every bar keeps 3:1 against the card in every theme, the running one too', () => {
    const opacity = (selector: string) =>
      Number(/opacity: ([\d.]+)/.exec(ruleBody(css, selector) ?? '')?.[1] ?? 1);
    const marks = [
      { token: 'pg-chart-ok', alpha: 1 },
      { token: 'pg-chart-ok', alpha: opacity('.partial .barOk') },
      { token: 'pg-chart-failure', alpha: 1 },
      { token: 'pg-chart-failure', alpha: opacity('.partial .barFailed') },
    ];
    expect(ruleBody(css, '.barOk')).toContain('var(--pg-chart-ok)');
    for (const [theme, tokens] of Object.entries(THEMES)) {
      for (const surface of ['pg-page']) {
        const card = mustColor(tokens, surface);
        for (const { token, alpha } of marks) {
          const bar = over({ ...mustColor(tokens, token), a: alpha }, card);
          const ratio = contrast(bar, card);
          if (ratio < 3)
            throw new Error(`${theme} --${token} at ${alpha} on --${surface}: ${ratio}`);
        }
      }
    }
  });

  test("the focus ring is the controls' 3:1 accent ring", () => {
    const focus = ruleBody(css, '.plot:focus-visible');
    expect(focus).toContain('outline: 2px solid var(--pg-focus)');
    for (const tokens of Object.values(THEMES)) {
      expect(
        contrast(mustColor(tokens, 'pg-focus'), mustColor(tokens, 'pg-page'))
      ).toBeGreaterThanOrEqual(3);
    }
  });
});

const MIN = 60_000;
const failure = (msAgo: number, over: Record<string, unknown> = {}) =>
  normalizeClientRequests({
    requests: [
      {
        ts: new Date(NOW - msAgo).toISOString(),
        deviceName: 'laptop',
        model: 'claude-opus-5-5',
        status: 529,
        failed: true,
        errorMessage: `failed ${msAgo / MIN} min ago`,
        requestId: `req-${msAgo}`,
        ...over,
      },
    ],
  })[0];

describe('the page draws with the clock of its last read', () => {
  test('failure rows follow the window: an older failure is left out', () => {
    const html = render(
      reads({ failures: { data: [failure(10 * MIN), failure(3 * 60 * MIN)], error: null } }),
      { timeWindow: '1h' }
    );
    expect(html).toContain('failed 10 min ago');
    expect(html).not.toContain('failed 180 min ago');
  });

  test('a failed read keeps the clock moving: rows are judged by the last read, not the last good one', () => {
    const summary = { data: { range: windowRange('1h', NOW), summary: SUMMARY }, error: null };
    const data = reads({
      summary,
      failures: { data: [failure(10 * MIN), failure(3 * 60 * MIN)], error: null },
      // The last good read was two hours ago; the last read, failed or not, was now.
      updatedAt: NOW - 120 * MIN,
      checkedAt: NOW,
    });
    const html = render(data, { timeWindow: '1h' });
    expect(html).toContain('failed 10 min ago');
    expect(html).not.toContain('failed 180 min ago');
  });
});

describe('one banner when every read fails alike', () => {
  const down = 'connect ECONNREFUSED';
  const failing = reads({
    status: { ...reads().status, error: down },
    pools: { ...reads().pools, error: down },
    summary: { ...reads().summary, error: down },
    failures: { data: [failure(5 * MIN)], error: down },
  });
  const attention = { ...CALM, error: down };

  test('the page says it once, with Retry, and every section keeps its data, marked stale', () => {
    const html = render(failing, { attention });
    expect(count(html, 'role="alert"')).toBe(1);
    expect(count(html, down)).toBe(1);
    expect(count(html, '>Retry<')).toBe(1);
    // The last good numbers and rows stay.
    expect(html).toContain('4,517');
    expect(html).toContain('failed 5 min ago');
    expect(count(html, '>Stale<')).toBeGreaterThanOrEqual(5);
  });

  test('on a cold load, the banner has the one Retry and the sections say quietly that nothing loaded', () => {
    const cold = reads({
      status: { data: null, error: down },
      pools: { data: null, error: down },
      summary: { data: null, error: down },
      failures: { data: null, error: down },
      anyRequest: { data: null, error: down },
    });
    const html = render(cold, { attention: { data: null, error: down } });
    expect(html).toContain('Nothing has loaded yet');
    // Nobody knows, so nothing says that all is calm.
    expect(html).not.toContain('Nothing needs you');
    expect(html).not.toContain('Showing the last data');
    expect(html).not.toContain('>Stale<');
    expect(count(html, 'role="alert"')).toBe(1);
    expect(count(html, '>Retry<')).toBe(1);
    expect(count(html, down)).toBe(1);
    // The verdict, Needs you, the pools, the chart, the failures, and the two top lists each say so
    // quietly.
    expect(count(html, '>Not loaded<')).toBe(7);
  });

  test('a section that holds data stays stale while one without data says quietly that nothing loaded', () => {
    const mixed = reads({
      status: { data: null, error: down },
      pools: { data: null, error: down },
      summary: { ...reads().summary, error: down },
      failures: { data: null, error: down },
    });
    const html = render(mixed, { attention: { data: null, error: down } });
    expect(html).toContain('Showing the last data that loaded');
    // The tiles, the chart, and the top lists keep the summary's numbers, marked stale.
    expect(html).toContain('4,517');
    expect(count(html, '>Stale<')).toBeGreaterThanOrEqual(3);
    // The verdict, Needs you, the pools, and the failures have nothing to keep.
    expect(count(html, '>Not loaded<')).toBe(4);
    expect(count(html, 'role="alert"')).toBe(1);
    expect(count(html, '>Retry<')).toBe(1);
  });

  test('after a first load where only one read failed, the strip claims neither a time nor that nothing loaded', () => {
    const html = render(
      { ...reads({ failures: { data: null, error: down } }), updatedAt: null },
      { attention }
    );
    expect(html).toContain('4,517');
    expect(html).not.toContain('>Not loaded<');
  });

  test('different errors stay with their sections', () => {
    const html = render(reads({ pools: { ...reads().pools, error: 'pools down' } }), { attention });
    expect(html).not.toContain("Couldn't reach the server");
    expect(html).toContain('pools down');
  });
});
