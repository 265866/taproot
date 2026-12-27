/**
 * Layout of Accounts, Usage and the app log on phones and narrow windows, checked in the compiled
 * styles. `touchAndType.test.ts` has the sizes of controls and text.
 */
import { describe, expect, test } from 'bun:test';
import '@/i18n';
import { en } from '@/i18n/resources';
import { LEDGER_SORTS } from '@/features/taproot-quota/model/ledger';
import {
  compileStyles,
  declared,
  pergolaStyles,
  readSource,
  rulesOf,
  sourceFiles,
  valueOf,
} from './helpers/styles';

const px = (body: string, property: string) => Number.parseFloat(valueOf(body, property) ?? '');

describe('desktop controls that wrap', () => {
  test('Accounts: the dates and their arrows stay one group at the end of the row', () => {
    const css = compileStyles('features/accounts/components/ViewControls.module.scss');
    const dates = declared(css, '.dates');
    expect(dates).toContain('flex-wrap: nowrap');
    expect(dates).toContain('margin-left: auto');
    expect(css).not.toContain('.spacer');
    const tsx = readSource('features/accounts/components/ViewControls.tsx');
    const group = tsx.slice(tsx.indexOf('className={styles.dates}'));
    expect(group.indexOf('styles.rangeLabel')).toBeLessThan(group.indexOf('dateControls(false)'));
    expect(group.indexOf('dateControls(false)')).toBeLessThan(
      group.indexOf('</span>\n      </div>')
    );
  });

  test('Usage: the tabs have a line of their own, and the range wraps under them', () => {
    const page = readSource('features/taproot-usage/TaprootUsagePage.tsx');
    const desktop = page.slice(page.indexOf(') : (', page.indexOf('{phone ? (')));
    expect(desktop.indexOf('<Tabs')).toBeGreaterThan(0);
    expect(desktop.indexOf('<Tabs')).toBeLessThan(desktop.indexOf('styles.controls'));
    const controls = declared(
      compileStyles('features/taproot-usage/Usage.module.scss'),
      '.controls'
    );
    expect(controls).toContain('flex-wrap: wrap');
    // The line is the tabs' own, so it stays under them.
    const tabs = pergolaStyles('src/layout/Tabs.css');
    expect(declared(tabs, '.pg-tabs::after')).toContain('background: var(--pg-line-strong)');
  });
});

describe('a tap leaves no focus ring', () => {
  test('controls ring keyboard focus only', () => {
    // Pergola rings every control in one place. A field shows its focus on a tap too.
    expect(pergolaStyles('base.css')).toMatch(/\):focus-visible \{\s*outline: 2px solid/);
    const own = sourceFiles('.module.scss').filter((path) =>
      /:focus(?![-\w])/.test(readSource(path))
    );
    expect(own).toEqual(['components/TextArea.module.scss']);
  });
});

describe('the Accounts phone row', () => {
  test('the metric and View are the same height', () => {
    const css = compileStyles('features/accounts/components/ViewControls.module.scss');
    expect(declared(css, '.phoneRow')).toContain('align-items: stretch');
    const view = declared(css, '.phoneRow .viewButton');
    expect(view).toContain('height: auto');
    expect(px(view, 'min-height')).toBe(44);
  });

  test('below 375 px the metric moves into the View sheet', () => {
    expect(readSource('features/accounts/AccountsPage.tsx')).toContain(
      "const metricBeside = useMediaQuery('(min-width: 375px)')"
    );
  });
});

describe('the Sort menu', () => {
  test('names every sort', () => {
    const ledger = (en as { taproot_quota: { ledger: Record<string, string> } }).taproot_quota
      .ledger;
    for (const sort of LEDGER_SORTS) expect(ledger[`sort_${sort}`]).toBeTruthy();
  });

  test('its list is as wide as its longest option, and never wider than the window', () => {
    const list = pergolaStyles('src/controls/Select.css');
    const popup = declared(list, '.pg-select-popup');
    expect(popup).toMatch(/min-width: /);
    expect(popup).toMatch(/max-width: [^;]*100vw/);
  });
});

describe('the full-screen log over the page', () => {
  test('stops the window from scrolling, and keeps the room of a scrollbar that was there', () => {
    const css = compileStyles('features/taproot-logs/appLogs/AppLogsPanel.module.scss');
    expect(declared(css, ':global(html.log-fullscreen)')).toContain('overflow: hidden');
    // On <body> as well, it would make the body the scroller of the sticky strip.
    expect(css).not.toMatch(/body\.log-fullscreen/);
    expect(declared(css, ':global(html.log-fullscreen-gutter)')).toContain(
      'scrollbar-gutter: stable'
    );
  });
});

describe('the tiles of Usage on a phone', () => {
  test('the cost takes a row, and cache hit too, so no place is left empty', () => {
    const css = compileStyles('features/taproot-usage/Usage.module.scss');
    const narrow = '@container pg-stats (max-width: 479.98px)';
    const ends = rulesOf(css).filter((rule) => /grid-column: 1 ?\/ ?-1/.test(rule.body));
    expect(ends).toHaveLength(1);
    expect(ends[0].media).toEqual([narrow]);
    expect(css).toContain(':is(:first-child, :last-child)');
    // Pergola goes down to two in a row at the same width.
    expect(pergolaStyles('src/content/StatTiles.css')).toContain(narrow);
    const tiles = readSource('features/taproot-usage/components/KpiTiles.tsx');
    const names = [
      ...tiles
        .slice(0, tiles.indexOf('</StatTiles>'))
        .matchAll(/label=\{t\('taproot_usage\.kpi\.(\w+)'/g),
    ];
    expect(names.map(([, name]) => name)).toEqual([
      'label',
      'cost',
      'requests',
      'failure_rate',
      'cache_hit',
    ]);
  });
});

describe('the app log toolbar on a touch screen', () => {
  test("its buttons are Pergola's, and each keeps a finger's room", () => {
    const tsx = readSource('features/taproot-logs/appLogs/AppLogsPanel.tsx');
    const start = tsx.indexOf('<div className={styles.toolbar}>');
    expect(tsx.slice(start, tsx.indexOf('</div>', start))).not.toContain('<button');
    // Nothing on the page makes them smaller again.
    expect(readSource('features/taproot-logs/appLogs/AppLogsPanel.module.scss')).not.toContain(
      '.pg-'
    );
  });
});
