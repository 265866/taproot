import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '../src');

test('every dialog says its own notices, because toasts wait until it closes', () => {
  const own = join('components', 'common', 'Dialog.tsx');
  const others = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx') && file !== own)
    .filter((file) => {
      const source = readFileSync(join(SRC, file), 'utf8');
      const names = source.match(/import \{([^}]*)\} from 'pergola';/)?.[1] ?? '';
      return names.split(',').some((name) => name.trim() === 'Dialog');
    });
  expect(others).toEqual([]);
});
