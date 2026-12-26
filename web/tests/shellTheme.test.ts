import { describe, expect, test } from 'bun:test';
import { themeScript } from 'pergola/theme-script';
import { THEME_OPTIONS } from '@/stores/useThemeStore';
import { STORAGE_KEY_THEME } from '@/utils/constants';
import { THEMES, contrast, mustColor, over, readWeb } from './helpers/themeTokens';

const script = readWeb('index.html').match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';

/** Runs index.html's inline theme script against a stored value and a system preference. */
function firstFrame(stored: string | null, systemDark = false) {
  const attributes: Record<string, string> = {};
  new Function('localStorage', 'matchMedia', 'document', script)(
    { getItem: (key: string) => (key === STORAGE_KEY_THEME ? stored : null) },
    () => ({ matches: systemDark }),
    {
      documentElement: {
        setAttribute: (name: string, value: string) => void (attributes[name] = value),
      },
    }
  );
  return [attributes['data-theme'], attributes['data-pg-mode']];
}

/** What versions before Pergola stored. */
const persisted = (theme: string, resolvedTheme = theme === 'dark' ? 'dark' : 'light') =>
  JSON.stringify({ state: { theme, resolvedTheme }, version: 0 });

describe('first frame theme', () => {
  test("is Pergola's own script, with the key and the default that the provider has", () => {
    const lines = (text: string) => text.split('\n').map((line) => line.trim());
    expect(lines(script).filter(Boolean)).toEqual(
      lines(themeScript(THEME_OPTIONS)).filter(Boolean)
    );
    expect(THEME_OPTIONS).toMatchObject({ storageKey: 'cli-proxy-theme', defaultChoice: 'dark' });
  });

  test('paints what older versions stored, and the paper theme as the light one', () => {
    expect(firstFrame(persisted('light'))).toEqual(['light', 'light']);
    expect(firstFrame(persisted('white'))).toEqual(['light', 'light']);
    expect(firstFrame(persisted('dark'))).toEqual(['dark', 'dark']);
    expect(firstFrame(persisted('auto', 'dark'), false)).toEqual(['auto', 'light']);
    expect(firstFrame(persisted('auto', 'light'), true)).toEqual(['auto', 'dark']);
  });

  test('paints what Pergola stores', () => {
    expect(firstFrame('light')).toEqual(['light', 'light']);
    expect(firstFrame('dark')).toEqual(['dark', 'dark']);
    expect(firstFrame('auto', true)).toEqual(['auto', 'dark']);
  });

  test('falls back to dark for a missing, unknown, or broken value', () => {
    for (const stored of [null, persisted('bogus', 'bogus'), '{not json']) {
      expect(firstFrame(stored)).toEqual(['dark', 'dark']);
    }
  });
});

describe('error text and danger buttons meet WCAG AA', () => {
  const errorTint = { r: 198, g: 87, b: 70, a: 0.1 };
  const components = readWeb('src/styles/components.scss');

  test('error boxes and the claim error use the theme failure text', () => {
    const rule = (selector: string) =>
      components.slice(components.indexOf(`\n${selector} {`)).split('\n}')[0];
    expect(rule('.error-box')).toContain('color: var(--failure-badge-text);');
    expect(rule('.connection-gate-error')).toContain('color: var(--failure-badge-text);');
  });

  for (const [mode, tokens] of Object.entries(THEMES)) {
    test(`${mode}: failure text on the tinted error box reaches 4.5:1 on page and cards`, () => {
      for (const surface of ['bg-secondary', 'bg-primary']) {
        const background = over(errorTint, mustColor(tokens, surface));
        const ratio = contrast(mustColor(tokens, 'failure-badge-text'), background);
        expect({ surface, aa: ratio >= 4.5 }).toEqual({ surface, aa: true });
      }
    });
  }

  test('white text on the danger button reaches 4.5:1', () => {
    const fill = readWeb('src/styles/variables.scss').match(/\$danger-fill: (#[0-9a-f]{6});/i)?.[1];
    expect(fill).toBeDefined();
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const n = parseInt(fill!.slice(1), 16);
    expect(contrast(white, { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 })).toBeGreaterThan(
      4.5
    );
    expect(components).toContain('background-color: $danger-fill;');
  });
});

describe('focus rings', () => {
  for (const [mode, tokens] of Object.entries(THEMES)) {
    test(`${mode}: the accent ring reaches 3:1 against the page`, () => {
      const ratio = contrast(mustColor(tokens, 'accent'), mustColor(tokens, 'bg-secondary'));
      expect(ratio).toBeGreaterThanOrEqual(3);
    });
  }
});
