/** What keeps a page from doing the same work twice as it opens. */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { leaveDom } from './helpers/leaveDom';

beforeAll(() => GlobalRegistrator.register({ url: 'http://localhost/' }));
afterAll(leaveDom);

test('Recharts finds the element it measures in, and a label changes the text it has', async () => {
  const { prepareChartText } = await import('@/components/common/chartText');
  prepareChartText(document);
  prepareChartText(document);
  const spans = document.querySelectorAll('#recharts_measurement_span');
  expect(spans).toHaveLength(1);
  // The id is Recharts' own. Another one there, and it would make an element of its own again.
  const source = await Bun.file('node_modules/recharts/es6/util/DOMUtils.js').text();
  expect(source).toContain("var MEASUREMENT_SPAN_ID = 'recharts_measurement_span'");
  expect(source).toContain('measurementSpan.textContent = ');
  const text = spans[0].firstChild;
  spans[0].textContent = '150%';
  expect(spans[0].firstChild === text).toBe(true);
  expect(spans[0].innerHTML).toBe('150%');
  expect(spans[0].textContent).toBe('150%');
});

test('the plugins are read once for two that ask together, and anew after that', async () => {
  const { pluginsApi } = await import('@/services/api');
  const { readPlugins } = await import('@/features/plugins/readPlugins');
  const list = spyOn(pluginsApi, 'list').mockImplementation(async () => ({ plugins: [] }) as never);
  const [a, b] = await Promise.all([readPlugins(), readPlugins()]);
  expect(a === b).toBe(true);
  expect(list).toHaveBeenCalledTimes(1);
  await readPlugins();
  expect(list).toHaveBeenCalledTimes(2);
  list.mockRestore();
});
