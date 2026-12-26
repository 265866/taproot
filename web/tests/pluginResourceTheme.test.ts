import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const readSource = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Source contracts only: these do not verify iframe painting in a browser.
describe('plugin resource theme backgrounds', () => {
  const page = readSource('src/features/plugins/PluginResourcePage.module.scss');

  for (const selector of ['page', 'frame']) {
    test(`${selector} uses the theme background`, () => {
      const block = page.match(new RegExp(`\\.${selector}\\s*\\{([^}]+)\\}`))?.[1];
      expect(block).toContain('background: var(--bg-secondary);');
      expect(block).not.toMatch(/#fff(?:fff)?\b/i);
    });
  }

  test('the layers around it paint no background of their own, so the theme shows through', () => {
    const transition = readSource('src/components/common/PageTransition.scss');
    const wrapper = readSource('src/components/layout/LegacyPage.module.scss');
    expect(wrapper).not.toContain('background');
    expect(transition.match(/background: [^;]+;/g)).toEqual(['background: var(--pg-page);']);
  });
});
