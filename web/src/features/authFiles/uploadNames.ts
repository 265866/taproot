/**
 * Where the server puts an uploaded file: `storeUploadedAuthFile` in
 * internal/api/handlers/management/auth_files_crud.go, behind Go's reader of multipart forms.
 */

/** What Go's `unicode.IsSpace` takes for a space; `String.trim` differs by two characters. */
const GO_SPACE = '\\t-\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const OUTER_SPACE = new RegExp(`^[${GO_SPACE}]+|[${GO_SPACE}]+$`, 'g');

/** The name as it arrives: a browser escapes quotes and line ends, and Go drops some backslashes. */
const received = (name: string): string =>
  name
    .replace(/\n/g, '%0A')
    .replace(/\r/g, '%0D')
    .replace(/"/g, '%22')
    .replace(/\\([()<>@,;:\\"/[\]?=])/g, '$1');

/** Go's `filepath.Base` */
const base = (path: string, separator: RegExp): string =>
  path.split(separator).filter(Boolean).pop() ?? '';

/** The name the file gets: one on Linux and macOS, and another on Windows if it has a backslash. */
export function storedNames(name: string): string[] {
  const stored = (separator: RegExp) =>
    base(base(received(name), separator).replace(OUTER_SPACE, ''), separator);
  return [...new Set([stored(/\//), stored(/[/\\]/)])];
}

/** Disks on macOS and Windows take names that differ in case, or in how an accent is written, for one. */
const folded = (name: string): string => name.normalize('NFC').toUpperCase().toLowerCase();

/** Whether an upload may land on a file with this name. The page can't see the server's disk. */
export const mayReplace = (upload: string, stored: string): boolean =>
  storedNames(upload).some((name) => folded(name) === folded(stored));

/** The names in one upload that may end up as one file. */
export const sharedNames = (uploads: string[]): string[] =>
  uploads.filter((name, i) =>
    uploads.some((other, j) => i !== j && storedNames(other).some((s) => mayReplace(name, s)))
  );
