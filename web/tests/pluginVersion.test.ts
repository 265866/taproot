import { describe, expect, test } from 'bun:test';
import { comparePluginVersions } from '../src/features/plugins/pluginVersion';

describe('plugin versions compare as in internal/pluginstore/version.go', () => {
  const cases: Array<[string, string, number | null]> = [
    ['1.3.0', 'v1.3', 0],
    ['1.3', '1.3.0.0', 0],
    ['1.10', '1.9', 1],
    ['1.2.9', '1.3', -1],
    ['V2', '2.0', 0],
    ['nightly-5', 'nightly-5', 0],
    ['nightly-5', 'nightly-6', null],
    ['1.3.0-rc1', '1.3.0', null],
    ['', '1.0', null],
    ['1..0', '1.0.0', null],
    ['9223372036854775808', '1', null],
  ];
  test.each(cases)('%s and %s: %p', (left, right, expected) => {
    expect(comparePluginVersions(left, right)).toBe(expected);
  });
});
