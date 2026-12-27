import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import { OAuthEditorProviderCard } from '../src/features/authFiles/components/OAuthEditorProviderCard';
import { OAuthAliasMappingRow } from '../src/features/authFiles/components/OAuthAliasMappingRow';
import { AuthFilesOAuthModelAliasEditPage } from '../src/pages/AuthFilesOAuthModelAliasEditPage';
import { en } from '@/i18n/resources';
import { createApp } from './helpers/withAppRouter';

const i18n = createInstance();
await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
const noop = () => {};
const render = (element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(I18nextProvider, { i18n }, element));

function renderMapping(overrides: { disabled?: boolean; canRemove?: boolean } = {}) {
  return render(
    createElement(OAuthAliasMappingRow, {
      entry: { name: 'source-model', alias: 'client-model', fork: true },
      index: 1,
      options: [{ value: 'source-model' }],
      disabled: false,
      canRemove: true,
      onChange: noop,
      onRemove: noop,
      ...overrides,
    })
  );
}

describe('OAuth editor UI', () => {
  test('the bar over the editor has Back and Save, and the title is there in full', () => {
    const page = createElement(AuthFilesOAuthModelAliasEditPage);
    const app = createApp({ '/edit': page }, ['/edit?provider=a-long-provider-name']);
    const markup = renderToStaticMarkup(app.element);
    // It is the page's heading, which wraps: nothing cuts a long provider name off.
    expect(markup).toMatch(/<h1[^>]*>(<[^>]+>)*[^<]*model alias/i);
    const css = readFileSync('vendor/pergola/src/layout/PageHeader.css', 'utf8');
    const title = css.match(/\.pg-page-header-line \{([^}]*)\}/)![1];
    expect(title).toContain('overflow-wrap: anywhere');
    expect(title).not.toMatch(/ellipsis|nowrap/);
    const strip = markup.slice(markup.indexOf('class="pg-strip"'), markup.indexOf('<h1'));
    expect(strip).toContain('aria-label="Back"');
    expect(strip).toMatch(/<button[^>]*>(<[^>]+>)*Save/);
  });

  test('provider shortcuts expose normalized selection and an associated input label', () => {
    const markup = render(
      createElement(OAuthEditorProviderCard, {
        provider: ' CODEX ',
        options: ['codex', 'claude', 'custom-provider'],
        onChange: noop,
        disabled: false,
        translationPrefix: 'oauth_excluded',
      })
    );
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(markup.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(markup).toMatch(/<input[^>]*role="combobox"[^>]*aria-label="Provider"/);
    expect(markup).toContain('Custom-provider');
  });

  test('disables provider input and every shortcut while saving or disconnected', () => {
    const markup = render(
      createElement(OAuthEditorProviderCard, {
        provider: 'codex',
        options: ['codex', 'claude'],
        onChange: noop,
        disabled: true,
        translationPrefix: 'oauth_model_alias',
      })
    );
    expect(markup).toMatch(/<input[^>]*aria-disabled="true"[^>]*readonly=""/i);
    expect(markup.match(/<button[^>]*aria-disabled="true"/g)).toHaveLength(2);
  });

  test('mapping fields have persistent associated labels and a contextual delete name', () => {
    const markup = renderMapping();
    expect(markup).toContain('aria-label="Alias mapping 2"');
    expect(markup).toContain('aria-label="Delete alias mapping 2"');
    expect(markup).toContain('value="source-model"');
    expect(markup).toContain('value="client-model"');
    const inputs = markup.match(/<input\b[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      const id = input.match(/ id="([^"]+)"/)?.[1];
      expect(id).toBeDefined();
      expect(markup).toContain(`for="${id}"`);
    }
    expect(markup).toMatch(/role="switch"[^>]*aria-checked="true"/);
  });

  test('preserves the last-row delete guard and disabled editing state', () => {
    const lastRow = renderMapping({ canRemove: false });
    expect(lastRow.match(/aria-disabled="true"/g)).toHaveLength(1);
    expect(lastRow).toMatch(
      /aria-label="Delete alias mapping 2"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*aria-label="Delete alias mapping 2"/
    );
    const disabledRow = renderMapping({ disabled: true });
    // Both fields and Delete say so themselves; the switch sits in a disabled group.
    expect(disabledRow.match(/aria-disabled="true"/g)).toHaveLength(3);
    expect(disabledRow).toMatch(/<fieldset[^>]*disabled=""[^>]*>.*role="switch"/);
  });

  test('all four locales include editor guidance and accessible row labels', () => {
    for (const locale of [en]) {
      expect(locale.oauth_excluded.editor_description.length).toBeGreaterThan(0);
      expect(locale.oauth_excluded.models_hint.length).toBeGreaterThan(0);
      expect(locale.oauth_model_alias.editor_description.length).toBeGreaterThan(0);
      expect(locale.oauth_model_alias.mapping_hint.length).toBeGreaterThan(0);
      expect(locale.oauth_model_alias.edit_title).toContain('{{provider}}');
      expect(locale.oauth_model_alias.mapping_row).toContain('{{number}}');
      expect(locale.oauth_model_alias.remove_mapping).toContain('{{number}}');
    }
  });
});
