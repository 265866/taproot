import { describe, expect, test } from 'bun:test';
import { mayReplace, sharedNames, storedNames } from '@/features/authFiles/uploadNames';

/** What the Go server named each upload, as its own list said afterwards (on Linux). */
const STORED: [upload: string, stored: string][] = [
  ['lead.json', 'lead.json'],
  [' lead.json', 'lead.json'],
  ['\tlead.json', 'lead.json'],
  ['\u00a0lead.json', 'lead.json'],
  ['\u0085lead.json', 'lead.json'],
  ['\u3000lead.json', 'lead.json'],
  ['\ufefflead.json', '\ufefflead.json'],
  ['lead.json ', 'lead.json'],
  ['LEAD.json', 'LEAD.json'],
  ['lead.JSON', 'lead.JSON'],
  ['dir/lead.json', 'lead.json'],
  ['dir/ lead.json', 'lead.json'],
  ['./lead.json', 'lead.json'],
  ['dir\\lead.json', 'dir\\lead.json'],
  ['a\\[b].json', 'a[b].json'],
  ['a\\\\b.json', 'a\\b.json'],
  ['a"b.json', 'a%22b.json'],
  ['a%22b.json', 'a%22b.json'],
  ['a;b.json', 'a;b.json'],
  ['a\nb.json', 'a%0Ab.json'],
  ['caf\u00e9.json', 'caf\u00e9.json'],
  ['cafe\u0301.json', 'cafe\u0301.json'],
];

describe('the name an upload gets', () => {
  for (const [upload, stored] of STORED) {
    test(`${JSON.stringify(upload)} is stored as ${JSON.stringify(stored)}`, () => {
      expect(storedNames(upload)[0]).toBe(stored);
      expect(mayReplace(upload, stored)).toBe(true);
    });
  }

  test('may be the same file on a disk that the page cannot see', () => {
    for (const upload of ['LEAD.json', 'lead.JSON', 'dir\\lead.json', 'C:\\dir\\Lead.json'])
      expect(mayReplace(upload, 'lead.json')).toBe(true);
    expect(mayReplace('cafe\u0301.json', 'caf\u00e9.json')).toBe(true);
    for (const upload of ['leads.json', 'lead (1).json', 'my lead.json', '\ufefflead.json'])
      expect(mayReplace(upload, 'lead.json')).toBe(false);
  });

  test('is looked for among the files of one upload too', () => {
    expect(sharedNames(['a.json', ' a.json', 'b.json'])).toEqual(['a.json', ' a.json']);
    expect(sharedNames(['a.json', 'A.json'])).toHaveLength(2);
    expect(sharedNames(['a.json', 'b.json'])).toEqual([]);
  });
});
