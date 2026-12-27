/**
 * The option controls of Accounts and Usage in static markup: one row on a desktop, and a View or
 * Options button with a dialog on a phone. `optionControlsDom.test.ts` works them.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import type { UsageSummary, UsageTotals } from '@/services/api/taproot';
import { ViewControls } from '@/features/accounts/components/ViewControls';
import { viewSummary } from '@/features/accounts/viewSummary';
import { Overview } from '@/features/taproot-usage/components/Overview';
import { defaultRange, shiftRange } from '@/features/taproot-quota/model/range';

const SRC = join(import.meta.dir, '../src');
const t = i18n.t.bind(i18n);
const html = (element: ReactElement) => renderToStaticMarkup(element);

const CLOCK = Date.parse('2026-11-10T12:00:00Z');
const base = {
  view: 'remaining' as const,
  burnHours: 3 as const,
  future: 'same' as const,
  range: defaultRange(CLOCK),
  clock: CLOCK,
  onViewChange: () => {},
  onBurnHoursChange: () => {},
  onFutureChange: () => {},
  onRangeChange: () => {},
  onProviderChange: () => {},
};
const providers = {
  types: ['all', 'claude', 'codex'],
  counts: { all: 6, claude: 3, codex: 3 },
  active: 'all',
};

describe("the View button's summary", () => {
  test('sums up the sheet: the metric only when it is in the sheet, dates only off the default', () => {
    const opts = { clock: CLOCK };
    expect(viewSummary(base, { ...opts, includeMetric: true }, t)).toEqual([
      'Remaining',
      '3h burn',
      'same pace',
    ]);
    expect(
      viewSummary(
        { ...base, view: 'drain', burnHours: 6, future: 'none' },
        { ...opts, includeMetric: false },
        t
      )
    ).toEqual(['6h burn', 'no more usage']);
    const earlier = viewSummary(
      { ...base, range: shiftRange(base.range, -1) },
      { ...opts, includeMetric: false },
      t
    );
    expect(earlier).toHaveLength(3);
    expect(earlier[2]).toMatch(/ – /);
  });
});

describe('Accounts controls on a phone', () => {
  test('where it fits, Remaining / Drain rate stays beside View', () => {
    const out = html(
      createElement(ViewControls, { ...base, phone: true, metricBeside: true, providers })
    );
    expect(out).toContain('role="radiogroup" aria-label="Chart view"');
    expect(out).toContain('aria-label="View: 3h burn, same pace"');
    expect(out).toContain('aria-haspopup="dialog"');
    // The provider filter stays as the tabs above; the dates live in the sheet.
    expect(out).not.toContain('aria-label="Provider"');
    expect(out).not.toContain('Today');
  });

  test('at 320 px the metric joins the summary instead', () => {
    const out = html(
      createElement(ViewControls, { ...base, phone: true, metricBeside: false, providers })
    );
    expect(out).not.toContain('role="radiogroup"');
    expect(out).toContain('aria-label="View: Remaining, 3h burn, same pace"');
    expect(out).toContain('<b>Remaining</b> · 3h burn · same pace');
  });
});

describe('Accounts controls on a desktop', () => {
  const out = html(
    createElement(ViewControls, { ...base, phone: false, metricBeside: true, providers })
  );

  test('one row: provider, metric, the Projection menu, and the dates', () => {
    const order = ['aria-label="Provider"', 'aria-label="Chart view"', 'Projection', 'Today'].map(
      (text) => out.indexOf(text)
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(out).toContain('3h burn · same pace');
    expect(out).not.toContain('View:');
  });

  test('each provider segment is named with its count, and Today waits until the dates move', () => {
    // The dot has no words, so what a segment says is its label and its count.
    const segments = [...out.matchAll(/<button[^>]*role="radio"[^>]*>(.*?)<\/button>/g)].map(
      ([, inside]) => inside.replace(/<[^>]*aria-hidden="true"[^>]*>.*?<\/[^>]+>/g, '')
    );
    expect(segments.map((inside) => inside.replace(/<[^>]+>/g, '')).slice(0, 3)).toEqual([
      'All 6',
      'Claude 3',
      'Codex 3',
    ]);
    // Pergola keeps a disabled button in the Tab order and says so.
    expect(out).toMatch(/<button[^>]*aria-disabled="true"[^>]*>(<[^>]+>)*Today/);
  });
});

describe("Usage's Group by menu", () => {
  const zero: UsageTotals = {
    requests: 0,
    failures: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    costUSD: 0,
    latencyP50Ms: null,
    latencyP95Ms: null,
    ttftP50Ms: null,
    ttftP95Ms: null,
  };
  const summary: UsageSummary = {
    totals: zero,
    buckets: [{ t: '2026-11-01T00:00:00Z', groups: {} }],
  };
  const overview = (stackBy?: Parameters<typeof Overview>[0]['stackBy']) =>
    html(
      createElement(Overview, {
        summary,
        byProvider: summary,
        groupBy: 'model',
        axis: { bucket: '1h', spanMs: 86_400_000, dayZone: 'local' },
        accountOrder: [],
        labelFor: (key: string) => key,
        stackBy,
      })
    );

  test('sits on the cost chart and names the chosen grouping, which may lead the data on screen', () => {
    const out = overview({ value: 'device', onChange: () => {} });
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('aria-label="Group by: Device"');
    expect(out.indexOf('API-equivalent cost')).toBeLessThan(out.indexOf('Group by'));
  });

  test('phones choose it in the Options sheet, so the chart has none', () => {
    expect(overview()).not.toContain('aria-haspopup="menu"');
  });
});

describe('the page wiring', () => {
  const read = (file: string) => readFileSync(join(SRC, file), 'utf8');

  test('Usage: phones get the view menu and the Options sheet, desktops the tabs with the range', () => {
    const page = read('features/taproot-usage/TaprootUsagePage.tsx');
    const phone = page.slice(
      page.indexOf('{phone ? ('),
      page.indexOf(') : (', page.indexOf('{phone ? ('))
    );
    expect(phone).toContain('<ChoiceButton<UsageTab>');
    expect(phone).toContain('<OptionsSheet');
    // The sheet's open state lives in OptionsSheet, so opening it does not re-render the page.
    const sheet = page.slice(page.indexOf('function OptionsSheet'));
    expect(sheet).toContain('aria-haspopup="dialog"');
    expect(sheet).toContain('<Dialog');
    expect(sheet).toContain('useState(false)');
    expect(page.slice(0, page.indexOf('function OptionsSheet'))).not.toMatch(/optionsOpen|<Dialog/);
    expect(phone).not.toContain('role="tablist"');
    expect(page).toContain('stackBy={phone ? undefined : stackBy}');
    // No per-page Show emails control anywhere (R4).
    expect(page).not.toMatch(/Show ?emails|ShowEmailsToggle/);
  });

  test('Accounts: phones move Refresh all into the ⋯ menu and keep Add account in view', () => {
    const page = read('features/accounts/AccountsPage.tsx');
    expect(page).toMatch(/\.\.\.\(phone\s*\?\s*\[\s*\{\s*id: 'refresh-quota'/);
    expect(page).toMatch(/\{phone \? null : \(\s*<Button[^]*?refresh_all/);
    expect(page).toContain('compact={phone}');
    expect(page).not.toMatch(/ShowEmailsToggle/);
  });
});
