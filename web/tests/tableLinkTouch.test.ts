/** Links in the Usage and Request Logs tables have 44 px for a finger, and nothing more for a mouse. */
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'sass';

const FEATURES = join(import.meta.dir, '../src/features');

test('the link class only applies on a touch screen, and makes 44 px', () => {
  const { css } = compile(join(FEATURES, 'taproot-usage/tableLink.module.scss'));
  const [before, inside] = css.split('@media (pointer: coarse) {');
  expect(before).not.toContain('{');
  expect(inside).toContain('min-width: 44px');
  expect(inside).toContain('padding-block: calc((44px - 1lh) / 2)');
});

test('every link button of the two features has it', () => {
  const files = ['taproot-usage', 'taproot-logs'].flatMap((feature) =>
    readdirSync(join(FEATURES, feature), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => join(FEATURES, feature, file))
  );
  let links = 0;
  for (const file of files) {
    for (const rest of readFileSync(file, 'utf8').split('variant="link"').slice(1)) {
      links += 1;
      expect(rest.trimStart()).toStartWith('className={tableLink.link}');
    }
  }
  expect(links).toBe(6);
});
