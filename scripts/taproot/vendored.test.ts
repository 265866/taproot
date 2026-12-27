import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyleft } from './copyleft';
import { vendoredLibrary } from './vendored';

const root = join(import.meta.dir, '../..');
const pergola = vendoredLibrary(join(root, 'web/vendor/pergola'));

describe('the library copied into the dashboard', () => {
  test('is named with its release and every license it comes with', () => {
    expect(pergola.name).toBe('pergola');
    expect(pergola.url).toBe(`https://github.com/265866/pergola/tree/${pergola.version}`);
    expect(pergola.license).toBe('MIT AND ISC AND OFL-1.1');
    expect(copyleft(pergola.license)).toBe('none');
  });

  test('is in THIRD_PARTY_NOTICES.md with its license and the notices of its icons and fonts', () => {
    const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    expect(notices).toContain(`- pergola ${pergola.version}, ${pergola.license} (${pergola.url})`);
    expect(notices).toContain(pergola.text.trim());
    expect(notices).toContain(pergola.notice.trim());
    for (const owner of ['Lucide Icons', 'JetBrains Mono Project', 'Inter Project']) {
      expect(notices).toMatch(new RegExp(`Copyright \\(?c?\\)? ?20\\d\\d (The )?${owner}`));
    }
  });

  test('stops when a release no longer states a license that the list names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vendored-'));
    try {
      writeFileSync(join(dir, 'package.json'), '{"name":"pergola","license":"MIT"}');
      writeFileSync(join(dir, 'vendored.json'), '{"repository":"https://example.com/p","tag":"v9"}');
      writeFileSync(join(dir, 'LICENSE'), 'MIT License');
      writeFileSync(join(dir, 'THIRD_PARTY_NOTICES.md'), 'ISC License');
      expect(() => vendoredLibrary(dir)).toThrow('no longer have OFL-1.1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
