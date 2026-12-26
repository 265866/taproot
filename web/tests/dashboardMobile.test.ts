/**
 * Older shared parts and the Dashboard's own on phones and touch screens, checked in the compiled
 * styles, and the pure helpers their narrow layouts use.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileString } from 'sass';
import '@/i18n';
import { tooltipLeft } from '@/features/dashboard/model/chart';
import { exampleAddress } from '@/features/dashboard/model/firstRun';

const SRC = join(import.meta.dir, '../src');
const PHONE = '@media (max-width: 767.98px)';
const COARSE = '@media (pointer: coarse)';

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

/** The at-rule blocks that start with `query`, each with its whole body. */
const blocks = (css: string, query: string) => {
  const out: string[] = [];
  for (let at = css.indexOf(query); at >= 0; at = css.indexOf(query, at + 1)) {
    let depth = 0;
    for (let i = at; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      if (css[i] === '}' && --depth === 0) {
        out.push(css.slice(at, i + 1));
        break;
      }
    }
  }
  return out;
};

/** The declarations of `selector` (exactly) inside any block that starts with `query`, or anywhere. */
const rule = (css: string, selector: string, query?: string) =>
  (query ? blocks(css, query) : [css])
    .flatMap((block) => {
      const found: string[] = [];
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[}{;\\s])${escaped}\\s*\\{([^}]*)\\}`, 'g');
      for (const match of block.matchAll(re)) found.push(match[2]);
      return found;
    })
    .join(';');

const px = (body: string, prop: string) => {
  const match = new RegExp(`(?:^|[;\\s])${prop}:\\s*([\\d.]+)px`).exec(body);
  return match ? Number(match[1]) : null;
};

describe('touch targets are 44 px on a touch screen of any width', () => {
  test('compact buttons and the older segmented control', () => {
    // Every .btn, compact ones included.
    expect(px(rule(compile('styles/components.scss'), '.btn', COARSE), 'min-height')).toBe(44);
    const segment = rule(compile('components/ui/SegmentedControl.module.scss'), '.segment', COARSE);
    expect(px(segment, 'height')).toBe(44);
    expect(px(segment, 'min-width')).toBe(44);
  });

  test('the unpriced-models summary', () => {
    const main = compile('features/dashboard/components/Main.module.scss');
    expect(px(rule(main, '.unpriced summary', COARSE), 'line-height')).toBe(44);
  });

  test("the Usage page's range, where Usage by device and by model land", () => {
    const touch = rule(compile('components/ui/SegmentedControl.module.scss'), '.segment', COARSE);
    expect(px(touch, 'height')).toBe(44);
    expect(px(touch, 'min-width')).toBe(44);
  });

  test("the Accounts page's date buttons", () => {
    const view = compile('features/accounts/components/ViewControls.module.scss');
    expect(px(rule(view, '.today', COARSE), 'height')).toBe(44);
  });
});

describe('small text', () => {
  test("the chart's axis labels and the Accounts tab counts are 11 px or more on phones", () => {
    const chart = compile('features/dashboard/components/TrafficChart.module.scss');
    expect(
      px(rule(chart, '.tick,\n  .rateTick,\n  .nowLabel,\n  .dayLabel', PHONE), 'font-size')
    ).toBe(11);
    const tabs = compile('features/authFiles/components/ProviderTabs.module.scss');
    expect(px(rule(tabs, '.tabCount'), 'font-size')).toBeGreaterThanOrEqual(11);
  });
});

describe('the chart tooltip stays inside the plot on phones', () => {
  // The plot's width at each phone width: the page's 14 px gutters, the card's border, and the
  // chart body's 12 px padding.
  const plotWidth = (viewport: number) => viewport - 2 * 14 - 2 - 2 * 12;
  const PAD = { left: 30, right: 38 };

  for (const viewport of [320, 360, 390]) {
    test(`${viewport} px: every bar of 24 and 30, for a narrow and a wide tooltip`, () => {
      const width = plotWidth(viewport);
      for (const bars of [24, 30]) {
        const step = (width - PAD.left - PAD.right) / bars;
        for (let i = 0; i < bars; i += 1) {
          const center = PAD.left + (i + 0.5) * step;
          for (const tooltipWidth of [160, 200]) {
            const left = tooltipLeft(center, width, tooltipWidth);
            expect(left).toBeGreaterThanOrEqual(0);
            expect(left + tooltipWidth).toBeLessThanOrEqual(width);
          }
        }
      }
    });
  }

  test('beside the bar when there is room, on its left near the right edge', () => {
    expect(tooltipLeft(100, 600, 160)).toBe(110);
    expect(tooltipLeft(550, 600, 160)).toBe(380);
    // A tooltip wider than the plot starts at its left edge; CSS caps it at the plot's width.
    expect(tooltipLeft(50, 120, 160)).toBe(0);
  });
});

describe('small helpers', () => {
  test("the address hint's example uses the server's real scheme and port", () => {
    expect(exampleAddress('http://127.0.0.1:8399')).toBe('http://server:8399');
    expect(exampleAddress('http://[::1]:8317')).toBe('http://server:8317');
    expect(exampleAddress('https://taproot.tailnet-0000.ts.net')).toBe('https://server');
  });
});

describe("the Accounts page's quota stats", () => {
  const css = compile('features/taproot-quota/quota.module.scss');

  test('wrap inside the card where four in a row do not fit, as beside a tablet sidebar', () => {
    const base = css.slice(css.indexOf('\n.stats {'), css.indexOf('}', css.indexOf('\n.stats {')));
    expect(base).toContain('flex-wrap: wrap');
    expect(base).not.toContain('grid-template-columns');
  });

  test('phones keep two even columns', () => {
    const phone = rule(css, '.stats', PHONE);
    expect(phone).toContain('display: grid');
    expect(phone).toContain('repeat(2, minmax(0, 1fr))');
  });
});
