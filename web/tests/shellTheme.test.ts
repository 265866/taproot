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
  test('a refused claim and a failed page show their error in a danger box', () => {
    expect(readWeb('src/router/ClaimScreen.tsx')).toContain('<Callout tone="danger"');
    expect(readWeb('src/router/RequestAccessScreen.tsx')).toContain('<Callout tone="danger"');
    const tones = readWeb('vendor/pergola/src/content/Tone.css');
    const danger = tones.slice(tones.indexOf('[data-tone="danger"]')).split('}')[0];
    expect(danger).toContain('--pg-tone-text: var(--pg-danger-text);');
    expect(danger).toContain('--pg-tone-soft: var(--pg-danger-soft);');
  });

  for (const [mode, tokens] of Object.entries(THEMES)) {
    test(`${mode}: failure text on the tinted box reaches 4.5:1 on the page and in dialogs`, () => {
      for (const surface of ['pg-page', 'pg-surface']) {
        const background = over(mustColor(tokens, 'pg-danger-soft'), mustColor(tokens, surface));
        const ratio = contrast(mustColor(tokens, 'pg-danger-text'), background);
        expect({ surface, aa: ratio >= 4.5 }).toEqual({ surface, aa: true });
      }
    });

    test(`${mode}: the label on the danger button reaches 4.5:1, at rest and under the pointer`, () => {
      for (const fill of ['pg-danger-fill', 'pg-danger-fill-hover']) {
        const ratio = contrast(mustColor(tokens, 'pg-on-danger'), mustColor(tokens, fill));
        expect(ratio).toBeGreaterThan(4.5);
      }
    });
  }
});

describe('focus rings', () => {
  for (const [mode, tokens] of Object.entries(THEMES)) {
    test(`${mode}: the ring reaches 3:1 against the page`, () => {
      const ratio = contrast(mustColor(tokens, 'pg-focus'), mustColor(tokens, 'pg-page'));
      expect(ratio).toBeGreaterThanOrEqual(3);
    });
  }
});
