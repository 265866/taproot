import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileString } from 'sass';

const WEB = join(import.meta.dir, '../..');
const SRC = join(WEB, 'src');

export const PHONE = '(max-width: 767.98px)';
export const COARSE = '(pointer: coarse)';
/** A phone, upright or held sideways. */
export const HANDHELD = '(max-width: 767.98px), (pointer: coarse) and (max-height: 500px)';

export const readSource = (path: string) => readFileSync(join(SRC, path), 'utf8');

/** One of the app's stylesheets as the browser gets it. Vite prepends the variables to each. */
export const compileStyles = (path: string) =>
  compileString(`@use "@/styles/variables.scss" as *;\n${readSource(path)}`, {
    url: new URL(`file://${join(SRC, path)}`),
    importers: [
      {
        findFileUrl: (url) =>
          url.startsWith('@/') ? new URL(`file://${join(SRC, url.slice(2))}`) : null,
      },
    ],
    logger: { warn: () => undefined },
  }).css;

/** Files under `src/` with this ending, with forward slashes. */
export const sourceFiles = (ending: '.tsx' | '.ts' | '.module.scss') =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith(ending))
    .sort();

/** A stylesheet of Pergola's, such as `src/controls/Button.css`. */
export const pergolaStyles = (path: string) =>
  readFileSync(join(WEB, 'vendor/pergola', path), 'utf8');

interface Rule {
  /** The at-rules around it, without layers, from the outside in. */
  media: string[];
  selectors: string[];
  body: string;
}

/** Every rule of a plain stylesheet, with its own declarations. */
export function rulesOf(css: string): Rule[] {
  const rules: Rule[] = [];
  const walk = (text: string, media: string[]) => {
    let from = 0;
    for (let open = text.indexOf('{'); open >= 0; open = text.indexOf('{', from)) {
      let depth = 1;
      let end = open + 1;
      for (; depth > 0 && end < text.length; end += 1) {
        if (text[end] === '{') depth += 1;
        if (text[end] === '}') depth -= 1;
      }
      const prelude = text.slice(from, open).split(';').at(-1)!.trim();
      const body = text.slice(open + 1, end - 1);
      if (/^@(media|supports|container|layer)/.test(prelude)) {
        const inside = prelude.startsWith('@layer') ? [] : [prelude.replace(/^@media /, '')];
        walk(body, [...media, ...inside]);
      } else if (!prelude.startsWith('@')) {
        const selectors = prelude.split(',').map((item) => item.trim().replace(/\s+/g, ' '));
        rules.push({ media, selectors, body });
      }
      from = end;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''), []);
  return rules;
}

/** What a stylesheet declares for one selector: outside every at-rule, or inside `media`. */
export const declared = (css: string, selector: string, media?: string) =>
  rulesOf(css)
    .filter((rule) => rule.media.join(' ') === (media ?? '') && rule.selectors.includes(selector))
    .map((rule) => rule.body)
    .join(';');

/** The last value that `body` gives a property. */
export const valueOf = (body: string, property: string) =>
  [...body.matchAll(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+)`, 'g'))].at(-1)?.[1].trim();
