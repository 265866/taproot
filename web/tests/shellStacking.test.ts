import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileString } from 'sass';

const SRC = new URL('../src/', import.meta.url);

// As vite.config.ts does: every SCSS file gets the shared variables, and `@/` is `src/`.
const compileScss = (relativePath: string) =>
  compileString(
    `@use "@/styles/variables.scss" as *;\n${readFileSync(new URL(relativePath, SRC), 'utf8')}`,
    {
      url: new URL(relativePath, SRC),
      importers: [
        { findFileUrl: (url) => (url.startsWith('@/') ? new URL(url.slice(2), SRC) : null) },
      ],
      logger: { warn: () => undefined },
    }
  ).css;

interface Rule {
  file: string;
  selector: string;
  body: string;
}

// Innermost blocks only, so a rule inside a media query comes out with its own selector.
const rulesOf = (file: string, css: string): Rule[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((match) => ({
    file,
    selector: match[1].trim(),
    body: match[2],
  }));

const pergola = readFileSync(new URL('../vendor/pergola/theme.css', import.meta.url), 'utf8');
const layer = (name: string) => Number(pergola.match(new RegExp(`--pg-z-${name}: (\\d+);`))?.[1]);

/** A number, one of Pergola's layers, or one of them with a step up or down. */
const zIndexOf = (rule: Rule) => {
  const value = rule.body.match(/(?:^|[;\s])z-index:\s*([^;]+)/)?.[1].trim();
  if (value === undefined) return undefined;
  const [, name, sign, step] =
    value.match(/^(?:calc\()?var\(--pg-z-(\w+)\)(?: ([+-]) (\d+)\))?$/) ?? [];
  const z = name ? layer(name) + Number(`${sign ?? '+'}${step ?? 0}`) : Number(value);
  expect({ value, number: Number.isFinite(z) }).toEqual({ value, number: true });
  return z;
};

const rules = readdirSync(fileURLToPath(SRC), { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.scss') && path !== 'styles/variables.scss')
  .flatMap((file) => rulesOf(file, compileScss(file)));

describe("the app's own layers sit between Pergola's", () => {
  const zOf = (file: string, selector: string) =>
    zIndexOf(
      rules.find(
        (rule) =>
          rule.file.endsWith(file) && rule.selector === selector && zIndexOf(rule) !== undefined
      )!
    )!;

  test('a dialog covers the frame, a list lies over it, and a toast over both', () => {
    const order = ['sticky', 'strip', 'sidebar', 'drawer', 'dialog', 'popup', 'toast'].map(layer);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });

  test('the full-screen log covers the frame and the phone menu, and a dialog covers it', () => {
    const log = zOf('AppLogsPanel.module.scss', '.logCardFullscreen');
    // The phone menu itself is one above its backdrop.
    expect(log).toBeGreaterThan(layer('drawer') + 1);
    expect(log).toBeLessThan(layer('dialog'));
  });

  test('a panel that opens in the page covers the frame', () => {
    expect(zOf('AddAccount.module.scss', '.panel')).toBeGreaterThan(layer('sidebar'));
    expect(zOf('ViewControls.module.scss', '.panel')).toBeGreaterThan(layer('sidebar'));
  });

  // A page's sticky bar comes after the strip in the document, so an equal z-index paints it
  // over the strip's buttons. A z-index in any block of that selector counts, including a phone
  // rule where the bar is static: a grid or flex item still stacks by it.
  test('every sticky bar inside a page stacks below the strip', () => {
    const sticky = new Set(
      rules
        .filter((rule) => /position:\s*sticky/.test(rule.body))
        .map((rule) => `${rule.file} ${rule.selector}`)
    );
    expect(sticky).toContain('features/routing/RoutingPage.module.scss .policy');

    const offenders = rules
      .filter((rule) => sticky.has(`${rule.file} ${rule.selector}`))
      .filter((rule) => (zIndexOf(rule) ?? -Infinity) >= layer('strip'))
      .map((rule) => `${rule.file} ${rule.selector}: z-index ${zIndexOf(rule)}`);
    expect(offenders).toEqual([]);
  });
});

// With one such rule anywhere, Chromium looks at it again for every text that comes or goes, and the
// charts write hundreds to measure them. Set an attribute or a class instead.
test('no rule asks what is inside of an element', () => {
  const library = new URL('../vendor/pergola/', import.meta.url);
  const pergolaRules = readdirSync(fileURLToPath(library), { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.css'))
    .flatMap((file) => rulesOf(file, readFileSync(new URL(file, library), 'utf8')));
  expect(pergolaRules.length).toBeGreaterThan(500);
  const asking = [...rules, ...pergolaRules].filter(({ selector }) => selector.includes(':has('));
  expect(asking).toEqual([]);
});
