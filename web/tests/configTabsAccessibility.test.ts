import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { ConfigTabs } from '@/features/config/components/ConfigTabs';

const noop = () => {};

describe('ConfigTabs accessibility', () => {
  test('announces validation errors and unsaved changes in the tab name', () => {
    const markup = renderToStaticMarkup(
      createElement(ConfigTabs, {
        active: 'common',
        errorCounts: { streaming: 2 },
        dirtyTabs: new Set(['streaming']),
        onChange: noop,
        children: null,
      })
    );
    const tab = markup
      .split('role="tab"')
      .find((part) => part.includes(i18n.t('config_management.visual.sections.streaming.title')));
    // The count and the dot are drawn; these words say them.
    expect(tab).toContain(
      `<span class="pg-sr-only">${i18n.t('config_management.meta_errors', { count: 2 })}</span>`
    );
    expect(tab).toMatch(
      /class="pg-tab-dirty" aria-hidden="true"><\/span><span class="pg-sr-only">/
    );
  });
});
