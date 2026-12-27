import { describe, expect, test } from 'bun:test';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/i18n';
import { Section, SegmentedControl } from 'pergola';
import { nextOption } from '@/features/accounts/components/nextOption';
import { intervalParts } from '@/utils/time/ago';
import { withApp } from './helpers/withApp';

/** As the pages draw them: with taproot's words and its email mask. */
const render = (element: ReactElement) => renderToStaticMarkup(withApp(element));

describe('Section', () => {
  const content = createElement('p', null, 'rows');

  test('ready: a heading named by its title, with caption, action, and content', () => {
    const html = render(
      createElement(Section, {
        title: 'Recent failures',
        caption: '5 in 24h',
        action: createElement('a', { href: '#/request-logs' }, 'Open in Request Logs'),
        children: content,
      })
    );
    const id = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<h2 id="${id}"`);
    expect(html).toContain('>5 in 24h<');
    expect(html).toContain('Open in Request Logs');
    expect(html).toContain('<p>rows</p>');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('Stale');
    expect(html).not.toContain('aria-busy');
  });

  test('first load: a skeleton that says it is loading', () => {
    const html = render(createElement(Section, { title: 'Traffic', loading: true }));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('>Loading<');
  });

  test('reloading with content keeps the content and no skeleton', () => {
    const html = render(
      createElement(Section, { title: 'Traffic', loading: true, children: content })
    );
    expect(html).toContain('<p>rows</p>');
    expect(html).not.toMatch(/pg-skeleton|>Loading</);
  });

  test('an empty list of rows is no content: the first load still shows its skeleton', () => {
    const rows: string[] = [];
    const html = render(
      createElement(Section, {
        title: 'Recent failures',
        loading: true,
        children: rows.map((row) => createElement('p', { key: row }, row)),
      })
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('>Loading<');
  });

  test('an empty list of rows is no content: an error takes the body, not marked stale', () => {
    const html = render(
      createElement(Section, {
        title: 'Recent failures',
        error: 'bad gateway',
        children: [null, false, []],
      })
    );
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('Stale');
    expect(html.match(/role="alert"/g)).toHaveLength(1);
  });

  test('failed with nothing loaded: the error takes the body, with Retry', () => {
    const html = render(
      createElement(Section, { title: 'Traffic', error: 'bad gateway', onRetry: () => undefined })
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Couldn&#x27;t load this: bad gateway');
    expect(html).toContain('>Retry<');
    expect(html).not.toContain('Stale');
  });

  test('failed after a good load: the last data stays, marked stale, under the error', () => {
    const html = render(
      createElement(Section, {
        title: 'Traffic',
        error: 'timeout',
        onRetry: () => undefined,
        children: content,
      })
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('>Stale<');
    expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf('<p>rows</p>'));
  });

  test('can be marked stale without an error, and offers no Retry without a handler', () => {
    const stale = render(
      createElement(Section, { title: 'Traffic', stale: true, children: content })
    );
    expect(stale).toContain('>Stale<');
    const noRetry = render(createElement(Section, { title: 'Traffic', error: 'x' }));
    expect(noRetry).not.toContain('>Retry<');
  });

  test('server error text is masked while emails are hidden', () => {
    const html = render(
      createElement(Section, { title: 'Pools', error: 'refresh failed for alice@example.com' })
    );
    expect(html).not.toContain('alice@example.com');
    expect(html).toContain('refresh failed for a');
  });

  test('an empty message still says what failed', () => {
    const html = render(createElement(Section, { title: 'Pools', error: ' ' }));
    expect(html).toContain('Couldn&#x27;t load this.');
  });
});

describe('SegmentedControl', () => {
  const options = ['1h', '24h', '7d', '30d'].map((value) => ({ value, label: value }));

  test('is a named radio group with one Tab stop on the selected option', () => {
    const html = render(
      createElement(SegmentedControl<string>, {
        options: [
          ...options.slice(0, 1),
          { value: '24h', label: 'Last 24 hours', content: '24h' },
          ...options.slice(2),
        ],
        value: '24h',
        onChange: () => undefined,
        label: 'Time window',
      })
    );
    expect(html).toContain('role="radiogroup" aria-label="Time window"');
    expect(html.match(/role="radio"/g)?.length).toBe(4);
    expect(html.match(/aria-checked="true"/g)?.length).toBe(1);
    expect(html).toMatch(
      /<button(?=[^>]*aria-checked="true")(?=[^>]*aria-label="Last 24 hours")[^>]*tabindex="0"/
    );
    expect(html.match(/tabindex="-1"/g)?.length).toBe(3);
  });

  test('an unknown value still leaves one Tab stop', () => {
    const html = render(
      createElement(SegmentedControl<string>, {
        options,
        value: '90d',
        onChange: () => undefined,
        label: 'Time window',
      })
    );
    expect(html.match(/tabindex="0"/g)?.length).toBe(1);
  });

  test('arrows step and wrap, Home and End jump, other keys do nothing', () => {
    expect(nextOption(1, 'ArrowRight', 4)).toBe(2);
    expect(nextOption(1, 'ArrowDown', 4)).toBe(2);
    expect(nextOption(3, 'ArrowRight', 4)).toBe(0);
    expect(nextOption(1, 'ArrowLeft', 4)).toBe(0);
    expect(nextOption(0, 'ArrowUp', 4)).toBe(3);
    expect(nextOption(2, 'Home', 4)).toBe(0);
    expect(nextOption(0, 'End', 4)).toBe(3);
    expect(nextOption(1, 'Enter', 4)).toBeNull();
    expect(nextOption(1, 'Tab', 4)).toBeNull();
    expect(nextOption(0, 'ArrowRight', 0)).toBeNull();
  });
});

describe('the refresh interval in the strip', () => {
  test('intervals read in seconds unless they are whole minutes', () => {
    expect(intervalParts(30_000)).toEqual({ unit: 'seconds', count: 30 });
    expect(intervalParts(90_000)).toEqual({ unit: 'seconds', count: 90 });
    expect(intervalParts(300_000)).toEqual({ unit: 'minutes', count: 5 });
  });
});
