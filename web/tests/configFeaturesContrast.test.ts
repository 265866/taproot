import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { THEMES, contrast, mustColor } from './helpers/themeTokens';

const FEATURES = ['src/features/config', 'src/features/routing', 'src/features/plugins'];
// Status hues and the faintest gray are for fills, borders, and decoration; text uses these.
const STATUS_TEXT = ['pg-ok-text', 'pg-danger-text', 'pg-warning-text', 'pg-text-faint'];
const FAILING_TEXT = /^\s*color: var\(--pg-(ok|warning|danger|chart-ok|chart-failure)\);/;

const stylesheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return stylesheets(path);
    return entry.name.endsWith('.scss') ? [path] : [];
  });

describe('config, routing, and plugin status text', () => {
  test('status text tokens meet WCAG AA on page and card surfaces in every theme', () => {
    for (const [theme, tokens] of Object.entries(THEMES)) {
      for (const text of STATUS_TEXT) {
        for (const surface of ['pg-page', 'pg-surface']) {
          const ratio = contrast(mustColor(tokens, text), mustColor(tokens, surface));
          expect({ theme, text, surface, pass: ratio >= 4.5 }).toEqual({
            theme,
            text,
            surface,
            pass: true,
          });
        }
      }
    }
  });

  test('stylesheets color text with those tokens, not the raw status hues', () => {
    const offenders = FEATURES.flatMap(stylesheets).flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) => (FAILING_TEXT.test(line) ? [`${path}:${index + 1}`] : []))
    );
    expect(offenders).toEqual([]);
  });
});
