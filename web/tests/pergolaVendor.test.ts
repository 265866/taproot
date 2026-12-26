import { afterAll, describe, expect, test } from 'bun:test';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PERGOLA_DIR, checksum, readRecord } from '../vendor/update-pergola';

const scratch = mkdtempSync(path.join(tmpdir(), 'pergola-vendor-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const copy = (name: string) => {
  const dir = path.join(scratch, name);
  cpSync(PERGOLA_DIR, dir, { recursive: true });
  return dir;
};

describe('the copy of Pergola', () => {
  const { tag, commit, files, sha256 } = readRecord();

  test('is the release it says, unedited (run `bun vendor/update-pergola.ts <tag>` instead)', () => {
    const { version } = JSON.parse(
      readFileSync(path.join(PERGOLA_DIR, 'package.json'), 'utf8')
    ) as { version: string };
    expect(tag).toBe(`v${version}`);
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    expect(checksum(PERGOLA_DIR)).toEqual({ files, sha256 });
  });

  test('brings its license', () => {
    expect(readFileSync(path.join(PERGOLA_DIR, 'LICENSE'), 'utf8')).toContain('MIT License');
  });

  test('an edited, added, removed, or renamed file changes the checksum', () => {
    const edited = copy('edited');
    writeFileSync(path.join(edited, 'theme.css'), '\n', { flag: 'a' });
    const added = copy('added');
    writeFileSync(path.join(added, 'src/extra.ts'), '');
    const removed = copy('removed');
    rmSync(path.join(removed, 'src/lib/cx.ts'));
    const renamed = copy('renamed');
    renameSync(path.join(renamed, 'format.ts'), path.join(renamed, 'format2.ts'));
    for (const dir of [edited, added, removed, renamed]) {
      expect(checksum(dir).sha256).not.toBe(sha256);
    }
    expect(checksum(copy('same')).sha256).toBe(sha256);
  });
});
