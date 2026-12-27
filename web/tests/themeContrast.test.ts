import { describe, expect, test } from 'bun:test';
import {
  THEMES,
  contrast,
  deltaE,
  luminance,
  mustColor,
  oklch,
  over,
  readWeb,
} from './helpers/themeTokens';

const SURFACES = [
  'pg-page',
  'pg-band',
  'pg-hover',
  'pg-fill',
  'pg-accent-soft',
  'pg-surface',
  'pg-surface-hover',
];
/** Faint text is for the page and its fills, never for a raised surface under the pointer. */
const TEXT = {
  'pg-text': SURFACES,
  'pg-text-muted': SURFACES,
  'pg-text-faint': SURFACES.slice(0, -1),
};

describe('dark theme: pure black with hairline cards', () => {
  const dark = THEMES.dark;
  const c = (name: string) => mustColor(dark, name);

  test('the page is pure black, and cards and fields are drawn on it', () => {
    expect(dark['pg-page']).toBe('#000000');
    for (const file of ['content/Section', 'content/StatTiles', 'controls/TextField']) {
      expect(readWeb(`vendor/pergola/src/${file}.css`)).toContain('background: var(--pg-page);');
    }
  });

  test('hairlines separate cards from the page, and fills stay below the hairline', () => {
    const steps = ['pg-page', 'pg-band', 'pg-hover', 'pg-fill', 'pg-line', 'pg-line-strong'];
    const levels = [...steps, 'pg-line-hover'].map((name) => luminance(c(name)));
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(new Set(levels).size).toBe(levels.length);
  });

  test('menus, popovers, and tooltips lift above the page with a visible border', () => {
    for (const surface of ['pg-surface', 'pg-tooltip']) {
      expect(luminance(c(surface))).toBeGreaterThan(luminance(c('pg-page')));
    }
    expect(luminance(c('pg-tooltip-border'))).toBeGreaterThan(luminance(c('pg-tooltip')));
    expect(luminance(c('pg-line-hover'))).toBeGreaterThan(luminance(c('pg-surface')));
  });

  test('the selected pill is a lifted neutral fill', () => {
    expect(luminance(c('pg-accent-soft'))).toBeGreaterThan(luminance(c('pg-hover')));
    expect(oklch(c('pg-accent-soft')).c).toBeLessThan(0.01);
  });

  test('the primary button is near-white with near-black text', () => {
    expect(luminance(c('pg-accent'))).toBeGreaterThan(0.85);
    expect(luminance(c('pg-on-accent'))).toBeLessThan(0.01);
  });
});

for (const [mode, tokens] of Object.entries(THEMES)) {
  describe(`${mode} theme contrast`, () => {
    const c = (name: string) => mustColor(tokens, name);

    test('text meets WCAG AA on every surface it is for, the selected pill included', () => {
      for (const [text, surfaces] of Object.entries(TEXT)) {
        for (const surface of surfaces) {
          const ratio = contrast(c(text), c(surface));
          expect({ surface, text, aa: ratio >= 4.5 }).toEqual({ surface, text, aa: true });
        }
      }
    });

    test('the selected pill is visible against the page', () => {
      const difference = Math.abs(luminance(c('pg-accent-soft')) - luminance(c('pg-page')));
      expect(difference).toBeGreaterThan(0.004);
    });

    test('primary button labels meet AA at rest and on hover', () => {
      for (const fill of ['pg-accent', 'pg-accent-hover']) {
        expect(contrast(c('pg-on-accent'), c(fill))).toBeGreaterThanOrEqual(4.5);
      }
    });

    test('focus outlines, switches, and field borders meet the 3:1 UI minimum', () => {
      for (const surface of SURFACES) {
        expect({ surface, ok: contrast(c('pg-focus'), c(surface)) >= 3 }).toEqual({
          surface,
          ok: true,
        });
      }
      expect(contrast(c('pg-input-border'), c('pg-page'))).toBeGreaterThanOrEqual(3);
      // A switch that is on draws its thumb in the accent's label color, on the accent.
      expect(contrast(c('pg-on-accent'), c('pg-accent'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c('pg-accent'), c('pg-track-off'))).toBeGreaterThanOrEqual(3);
    });

    test('a locked on switch stays distinct from an off one', () => {
      const dim = (rule: string) => Number(rule.match(/opacity: ([\d.]+)/)?.[1] ?? Number.NaN);
      const locked = readWeb('vendor/pergola/src/controls/Switch.css').split(
        '.pg-switch-track[aria-disabled] {'
      )[1];
      const app = readWeb('src/styles/app.scss');
      const own = app.slice(app.indexOf(":root[data-pg-mode='light'] .pg-switch-track"));
      const [track, thumb] =
        mode === 'white' ? [dim(own), dim(own.split('.pg-switch-thumb')[1])] : [dim(locked), 1];
      for (const surface of SURFACES) {
        const on = over({ ...c('pg-accent'), a: track }, c(surface));
        const off = c('pg-track-off');
        expect({ surface, ok: contrast(on, off) >= 1.5 }).toEqual({ surface, ok: true });
        // Its thumb still shows which side it is on.
        const knob =
          mode === 'white'
            ? over({ ...c('pg-on-accent'), a: thumb }, on)
            : over({ ...c('pg-on-accent'), a: track }, c(surface));
        expect({ surface, ok: contrast(knob, on) >= 3 }).toEqual({ surface, ok: true });
      }
    });

    test('the interface accent is neutral, so provider and status colors carry all the hue', () => {
      for (const name of ['pg-accent', 'pg-accent-hover', 'pg-accent-soft', 'pg-secondary']) {
        expect({ name, neutral: oklch(c(name)).c < 0.02 }).toEqual({ name, neutral: true });
      }
    });

    test('the provider colors keep their hues', () => {
      expect(oklch(c('provider-claude')).h).toBeLessThan(60);
      expect(oklch(c('provider-codex')).h).toBeGreaterThan(260);
      expect(oklch(c('provider-codex')).h).toBeLessThan(300);
      expect(oklch(c('provider-claude')).c).toBeGreaterThan(0.1);
      expect(oklch(c('provider-codex')).c).toBeGreaterThan(0.1);
    });

    test('the off track stands out from the page, or its white thumb does', () => {
      const thumb = c('pg-thumb');
      expect(contrast(thumb, c('pg-track-off'))).toBeGreaterThanOrEqual(3);
      for (const surface of ['pg-page', 'pg-hover']) {
        expect(contrast(c('pg-track-off'), c(surface))).toBeGreaterThanOrEqual(3);
      }
    });
  });
}

const STATUSES = ['ok', 'warning', 'danger', 'info'] as const;

for (const [mode, tokens] of Object.entries(THEMES)) {
  describe(`${mode} theme status tokens`, () => {
    const c = (name: string) => mustColor(tokens, name);

    test('status text meets AA on every surface and on its own tint', () => {
      for (const status of STATUSES) {
        const text = c(`pg-${status}-text`);
        for (const surface of SURFACES) {
          const tint = over(c(`pg-${status}-soft`), c(surface));
          const aa = contrast(text, c(surface)) >= 4.5 && contrast(text, tint) >= 4.5;
          expect({ status, surface, aa }).toEqual({ status, surface, aa: true });
        }
      }
    });

    test('status inks (icons, dots) reach the 3:1 UI minimum on every surface', () => {
      for (const status of STATUSES) {
        for (const surface of SURFACES) {
          const ok = contrast(c(`pg-${status}`), c(surface)) >= 3;
          expect({ status, surface, ok }).toEqual({ status, surface, ok: true });
        }
      }
    });

    test('a status tint is visible against the page', () => {
      for (const status of STATUSES) {
        const tint = over(c(`pg-${status}-soft`), c('pg-page'));
        const visible = Math.abs(luminance(tint) - luminance(c('pg-page'))) > 0.004;
        expect({ status, visible }).toEqual({ status, visible: true });
      }
    });

    test('ok, warning, and danger carry hue; info stays neutral like the interface', () => {
      expect(oklch(c('pg-ok')).h).toBeGreaterThan(140);
      expect(oklch(c('pg-ok')).h).toBeLessThan(180);
      expect(oklch(c('pg-warning')).h).toBeGreaterThan(60);
      expect(oklch(c('pg-warning')).h).toBeLessThan(100);
      expect(oklch(c('pg-danger')).h).toBeLessThan(45);
      // Warning and danger sit side by side in lists, so their inks must not read as one color.
      expect(deltaE(c('pg-warning'), c('pg-danger'))).toBeGreaterThanOrEqual(10);
      for (const name of ['pg-info', 'pg-info-text']) {
        expect({ name, neutral: oklch(c(name)).c < 0.02 }).toEqual({ name, neutral: true });
      }
    });

    test('status never borrows a provider color', () => {
      const providers = ['provider-claude', 'provider-codex'].map((name) => tokens[name]);
      for (const status of STATUSES) {
        for (const suffix of ['', '-text', '-soft', '-border']) {
          const value = tokens[`pg-${status}${suffix}`];
          expect(value).toBeDefined();
          expect(providers).not.toContain(value);
        }
      }
    });
  });
}

describe('type scale and spacing', () => {
  const root = THEMES.white;
  const px = (name: string) => {
    const value = root[name];
    expect({ name, defined: /^[\d.]+px$/.test(value ?? '') }).toEqual({ name, defined: true });
    return parseFloat(value);
  };

  test('the type roles grow in order, from tags to stat values', () => {
    const roles = ['tag', 'small', 'caption', 'meta', 'table', 'body', 'stat'];
    const sizes = roles.map((role) => px(`pg-fs-${role}`));
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(sizes.length);
    expect(px('pg-fs-body')).toBe(13);
  });

  test('spacing steps sit on a 4px grid', () => {
    for (const step of [1, 2, 3, 4, 5, 6, 7]) expect(px(`pg-space-${step}`)).toBe(step * 4);
  });
});
