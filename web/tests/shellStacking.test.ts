import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileString } from 'sass';
import { DROPDOWN_Z_INDEX } from '@/components/ui/selectPosition';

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

const zIndexOf = (rule: Rule) => {
  const value = rule.body.match(/(?:^|[;\s])z-index:\s*(-?\d+)/)?.[1];
  return value === undefined ? undefined : Number(value);
};

const rules = readdirSync(fileURLToPath(SRC), { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.scss') && path !== 'styles/variables.scss')
  .flatMap((file) => rulesOf(file, compileScss(file)));

const pergola = readFileSync(new URL('../vendor/pergola/theme.css', import.meta.url), 'utf8');
const layer = (name: string) => Number(pergola.match(new RegExp(`--pg-z-${name}: (\\d+);`))?.[1]);

describe("older pages stack between Pergola's layers", () => {
  const zOf = (file: string, selector: string) =>
    zIndexOf(
      rules.find(
        (rule) =>
          rule.file.endsWith(file) && rule.selector === selector && zIndexOf(rule) !== undefined
      )!
    )!;

  test('a bar at the bottom lies over the page and under the phone menu', () => {
    const bar = zOf('config/components/FloatingSaveBar.module.scss', '.container');
    expect(bar).toBeGreaterThan(layer('sidebar'));
    expect(bar).toBeLessThan(layer('drawer'));
  });

  test('a sheet covers the frame, its lists lie over it, and a confirmation over both', () => {
    for (const sheet of [
      zOf('Sheet/Sheet.module.scss', '.overlay'),
      zOf('BottomSheet.module.scss', '.backdrop'),
      zOf('styles/components.scss', '.modal-overlay'),
    ]) {
      // The phone menu itself is one above its backdrop.
      expect(sheet).toBeGreaterThan(layer('drawer') + 1);
      expect(DROPDOWN_Z_INDEX).toBeGreaterThan(sheet);
    }
    expect(DROPDOWN_Z_INDEX).toBeLessThan(layer('dialog'));
    expect(layer('dialog')).toBeLessThan(layer('toast'));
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
    expect(sticky).toContain('components/common/SecondaryScreenShell.module.scss .topBar');

    const offenders = rules
      .filter((rule) => sticky.has(`${rule.file} ${rule.selector}`))
      .filter((rule) => (zIndexOf(rule) ?? -Infinity) >= layer('strip'))
      .map((rule) => `${rule.file} ${rule.selector}: z-index ${zIndexOf(rule)}`);
    expect(offenders).toEqual([]);
  });
});
