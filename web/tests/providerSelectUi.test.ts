import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormField, Select } from 'pergola';
import { withApp } from './helpers/withApp';

test('a list in a field takes its label, its error and its locked state', () => {
  const markup = renderToStaticMarkup(
    withApp(
      createElement(FormField, {
        label: 'Action',
        error: 'Choose what happens',
        children: createElement(Select<string>, {
          value: 'stop',
          options: [{ value: 'stop', label: 'Stop' }],
          onChange: () => {},
          disabled: true,
        }),
      })
    )
  );
  const control = markup.match(/<(?:select|button)[^>]*>/)![0];
  const named = control.match(/\bid="([^"]+)"/)![1];
  expect(markup).toMatch(new RegExp(`<label[^>]*for="${named}"[^>]*>(<[^>]+>)*Action`));
  const described = control.match(/aria-describedby="([^"]+)"/)![1].split(' ');
  expect(
    described.some((id) => new RegExp(`id="${id}"[^>]*>.*?Choose what happens`).test(markup))
  ).toBe(true);
  expect(control).toContain('aria-invalid="true"');
  expect(control).toContain('aria-disabled="true"');
  expect(markup).toContain('Stop');
});
