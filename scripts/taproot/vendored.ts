// What third-party-notices.ts says of a library whose files the repository
// holds a copy of, so that no package manager knows of it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The licenses that Pergola's notice file states for what it brings along. */
const BROUGHT = [
  { license: 'ISC', says: 'ISC License' },
  { license: 'OFL-1.1', says: 'SIL OPEN FONT LICENSE Version 1.1' },
];

export function vendoredLibrary(dir: string) {
  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  const { name, license } = JSON.parse(read('package.json')) as { name: string; license: string };
  const { repository, tag } = JSON.parse(read('vendored.json')) as {
    repository: string;
    tag: string;
  };
  const notice = read('THIRD_PARTY_NOTICES.md');
  // A release that brings something else has to be looked at by a person.
  for (const { license: id, says } of BROUGHT) {
    if (!notice.includes(says)) throw new Error(`${name} ${tag}: its notices no longer have ${id}`);
  }
  return {
    name,
    version: tag,
    license: [license, ...BROUGHT.map((b) => b.license)].join(' AND '),
    url: `${repository}/tree/${tag}`,
    text: read('LICENSE'),
    notice,
  };
}
