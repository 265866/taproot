import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Combobox, FormField, isLayerOpen, openLayer, TextField } from 'pergola';
import '@/i18n';
import { PageErrorBoundary, PageErrorView } from '@/components/common/PageErrorBoundary';
import { TextArea } from '@/components/TextArea';
import { formatFileSize } from '@/utils/format';
import { withApp } from './helpers/withApp';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('formatFileSize', () => {
  test('prints whole bytes and binary units', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(1023)).toBe('1023 B');
    expect(formatFileSize(1536)).toBe('1.50 KB');
    expect(formatFileSize(5 * 1024 ** 2)).toBe('5.00 MB');
  });

  test('never prints an undefined unit', () => {
    expect(formatFileSize(0.5)).toBe('1 B');
    expect(formatFileSize(2 * 1024 ** 4)).toBe('2.00 TB');
    expect(formatFileSize(3 * 1024 ** 6)).toBe('3072.00 PB');
  });

  test('a negative or non-finite size is unknown', () => {
    for (const value of [-10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatFileSize(value)).toBe('—');
    }
  });
});

describe('a field', () => {
  /** What the ids in `aria-describedby` say, in the order they are read. */
  const descriptions = (html: string, control: string) => {
    const ids = html.match(new RegExp(`<${control}\\b[^>]*aria-describedby="([^"]+)"`))![1];
    return ids
      .split(' ')
      .map((id) => html.match(new RegExp(`id="${id}"[^>]*>(?:<[^>]+>)*([^<]+)`))?.[1]);
  };
  const extra = createElement('p', { id: 'extra', key: 'extra' }, 'Of this account');

  for (const [control, element] of [
    ['input', createElement(TextField, { 'aria-describedby': 'extra', key: 'field' })],
    ['textarea', createElement(TextArea, { value: '', 'aria-describedby': 'extra', key: 'field' })],
  ] as const) {
    test(`${control}: what the caller names joins the error instead of replacing it`, () => {
      const field = (props: { error?: string; hint?: string }) =>
        renderToStaticMarkup(
          withApp([
            createElement(FormField, { label: 'Name', key: 'form', ...props, children: element }),
            extra,
          ])
        );
      const wrong = field({ error: 'Required' });
      expect(descriptions(wrong, control).sort()).toEqual(['Of this account', 'Required']);
      expect(wrong).toMatch(new RegExp(`<${control}\\b[^>]*aria-invalid="true"`));
      const right = field({ hint: 'Shown on the card' });
      expect(descriptions(right, control).sort()).toEqual(['Of this account', 'Shown on the card']);
    });
  }
});

describe('a field with suggestions', () => {
  test('is a combobox with a label, and is described by its error', () => {
    const html = renderToStaticMarkup(
      withApp(
        createElement(FormField, {
          label: 'Model',
          error: 'Unknown model',
          children: createElement(Combobox, {
            value: '',
            onChange: () => undefined,
            options: [{ value: 'gpt-5', label: 'gpt-5' }],
            mode: 'free',
          }),
        })
      )
    );
    const input = html.match(/<input[^>]*>/)![0];
    expect(input).toContain('role="combobox"');
    expect(input).toContain('aria-expanded="false"');
    expect(input).toContain('aria-autocomplete="list"');
    expect(input).toContain('aria-invalid="true"');
    expect(html).toContain(`for="${input.match(/\bid="([^"]+)"/)![1]}"`);
    const described = input.match(/aria-describedby="([^"]+)"/)![1].split(' ')[0];
    expect(html).toMatch(new RegExp(`id="${described}"[^>]*>.*?Unknown model`));
  });
});

describe('a page whose code is still loading', () => {
  test('says so', () => {
    expect(read('src/router/MainRoutes.tsx')).toContain("label={t('common.loading')}");
  });
});

describe('page error boundary', () => {
  // Server rendering has no error boundaries, so the lifecycle is checked directly.
  test('catches a page error and clears it when the page changes', () => {
    const error = new Error('Failed to fetch dynamically imported module');
    const caught = { ...PageErrorBoundary.getDerivedStateFromError(error), resetKey: '/system' };
    expect(caught.error).toBe(error);
    expect(
      PageErrorBoundary.getDerivedStateFromProps({ resetKey: '/system', children: null }, caught)
    ).toBeNull();
    expect(
      PageErrorBoundary.getDerivedStateFromProps({ resetKey: '/usage', children: null }, caught)
    ).toEqual({ error: null, resetKey: '/usage' });
  });

  test('the recovery card names the failure and offers a reload', () => {
    const html = renderToStaticMarkup(
      createElement(PageErrorView, {
        error: new Error('Failed to fetch dynamically imported module'),
      })
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('This page failed to load');
    expect(html).toContain('Failed to fetch dynamically imported module');
    expect(html).toContain('Reload');
  });

  test('the recovery card leaves out an empty reason', () => {
    const html = renderToStaticMarkup(createElement(PageErrorView, { error: {} }));
    const title = html.indexOf('This page failed to load');
    expect(html.slice(title)).not.toMatch(/<p[^>]*>\s*<\/p>|undefined|\[object/);
  });

  test('the router and the page area both use it', () => {
    expect(read('src/App.tsx')).toContain('errorElement: <AppErrorScreen />');
    expect(read('src/router/MainRoutes.tsx')).toContain('<PageErrorBoundary resetKey=');
    expect(read('src/router/MainRoutes.tsx')).not.toContain('fallback={null}');
  });
});

describe('layer stack', () => {
  test('reports open layers, for shortcuts that must stay behind them', () => {
    expect(isLayerOpen()).toBe(false);
    const close = openLayer();
    expect(isLayerOpen()).toBe(true);
    close();
    expect(isLayerOpen()).toBe(false);
  });
});
