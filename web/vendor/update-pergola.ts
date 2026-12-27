/**
 * Copies a Pergola release into `vendor/pergola/`: `bun vendor/update-pergola.ts v0.1.1`.
 *
 * The copy is the release's own archive, unchanged. The Nix build has no network and cannot read a
 * GitHub package from the lockfile, so the dashboard keeps the files here instead of installing them.
 * `vendored.json` records the release and a checksum, and `tests/pergolaVendor.test.ts` fails when
 * the files no longer match it.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPOSITORY = 'https://github.com/265866/pergola';
export const PERGOLA_DIR = path.join(import.meta.dir, 'pergola');
export const RECORD = 'vendored.json';
/** What the release needs to have, or the copy would not work here. */
const REQUIRED = ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'package.json', 'index.ts', 'styles.css'];

export interface VendorRecord {
  repository: string;
  tag: string;
  commit: string;
  files: number;
  /** Of every file's path and content; see `checksum`. */
  sha256: string;
}

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      if (!entry.isFile()) throw new Error(`${entry.name} is not a plain file`);
      return path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll(path.sep, '/');
    })
    .filter((file) => file !== RECORD)
    .sort();

/** One checksum for a folder. A changed, added, removed, or renamed file changes it. */
export function checksum(dir: string): Pick<VendorRecord, 'files' | 'sha256'> {
  const files = filesIn(dir);
  const hash = createHash('sha256');
  for (const file of files) {
    const content = readFileSync(path.join(dir, file));
    hash.update(`${file}\0${content.length}\0`).update(content);
  }
  return { files: files.length, sha256: hash.digest('hex') };
}

export const readRecord = (dir = PERGOLA_DIR): VendorRecord =>
  JSON.parse(readFileSync(path.join(dir, RECORD), 'utf8')) as VendorRecord;

async function run(command: string[], stdin?: Uint8Array): Promise<string> {
  const child = Bun.spawn(command, { stdin, stdout: 'pipe', stderr: 'inherit' });
  const output = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) throw new Error(`${command[0]} failed`);
  return output.trim();
}

async function update(tag: string): Promise<void> {
  const url = `${REPOSITORY}/archive/refs/tags/${tag}.tar.gz`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const archive = Bun.gunzipSync(new Uint8Array(await response.arrayBuffer()));

  const work = mkdtempSync(path.join(tmpdir(), 'update-pergola-'));
  try {
    // GitHub writes the commit a tag stands for into the archive.
    const commit = await run(['git', 'get-tar-commit-id'], archive);
    await run(['tar', '-x', '--strip-components=1', '-C', work], archive);
    // Its ignore rules are for the library's own checkout and could hide a file of the copy here.
    rmSync(path.join(work, '.gitignore'), { force: true });

    const missing = REQUIRED.filter((file) => !existsSync(path.join(work, file)));
    if (missing.length > 0) throw new Error(`${tag} has no ${missing.join(', ')}`);
    const { version } = JSON.parse(readFileSync(path.join(work, 'package.json'), 'utf8')) as {
      version: string;
    };
    if (`v${version}` !== tag) throw new Error(`${tag} says it is version ${version}`);

    const record: VendorRecord = { repository: REPOSITORY, tag, commit, ...checksum(work) };
    await Bun.write(path.join(work, RECORD), `${JSON.stringify(record, null, 2)}\n`);
    rmSync(PERGOLA_DIR, { recursive: true, force: true });
    cpSync(work, PERGOLA_DIR, { recursive: true });
    console.log(`Copied Pergola ${tag} (${commit.slice(0, 9)}, ${record.files} files).`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [tag = '', ...rest] = process.argv.slice(2);
  if (!/^v\d+\.\d+\.\d+$/.test(tag) || rest.length > 0) {
    console.error('usage: bun vendor/update-pergola.ts v<major>.<minor>.<patch>');
    process.exit(2);
  }
  await update(tag);
}
