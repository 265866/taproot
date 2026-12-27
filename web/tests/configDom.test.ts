/** Drives the Config page's search and its jump to a folded setting in a DOM (happy-dom). */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { DEFAULT_VISUAL_VALUES } = await import('@/types/visualConfig');
const { ConfigSearch } = await import('@/features/config/components/ConfigSearch');
const { SectionAdvanced } = await import('@/features/config/components/sections/SectionAdvanced');
const { useFieldJump } = await import('@/features/config/hooks/useFieldJump');
const { useConfigDocument } = await import('@/features/config/hooks/useConfigDocument');
const { configFileApi } = await import('@/services/api/configFile');
const { useNotificationStore } = await import('@/stores');
const { findConfigFieldById } = await import('@/features/config/searchIndex');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(leaveDom);

const mount = async (element: ReturnType<typeof createElement>) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(withApp(element)));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
};
const type = (field: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = (field: HTMLElement, key: string) =>
  act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

test('Enter jumps to the best match, a pick to its own, and both keep what was typed', async () => {
  const jumps: string[] = [];
  const container = await mount(
    createElement(ConfigSearch, { onJump: (entry) => jumps.push(entry.fieldId) })
  );
  const field = container.querySelector('input')!;
  await press(field, 'Enter');
  expect(jumps).toEqual([]);

  await type(field, 'proxy url');
  await press(field, 'Enter');
  expect(jumps).toEqual(['proxyUrl']);
  expect(field.value).toBe('proxy url');

  await type(field, 'proxy');
  await act(async () => document.querySelectorAll<HTMLElement>('[role="option"]')[1].click());
  expect(jumps).toHaveLength(2);
  expect(jumps[1]).not.toBe('proxyUrl');
  expect(field.value).toBe('proxy');
});

test('a jump opens the folded group its setting is in, and only that one', async () => {
  const entry = findConfigFieldById('pluginsEnabled')!;
  function Page() {
    const { jumpToField } = useFieldJump({
      values: DEFAULT_VISUAL_VALUES,
      setActiveSection: () => {},
    });
    return createElement(
      'div',
      null,
      createElement('button', { id: 'jump', onClick: () => jumpToField(entry) }),
      createElement(SectionAdvanced, {
        values: DEFAULT_VISUAL_VALUES,
        disabled: false,
        onChange: () => {},
      })
    );
  }
  const container = await mount(createElement(Page));
  const open = () => container.querySelectorAll('[data-config-fold] [aria-expanded="true"]').length;
  expect(open()).toBe(0);
  await act(async () => {
    container.querySelector<HTMLElement>('#jump')!.click();
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  expect(open()).toBe(1);
  const row = container.querySelector('#cfg-field-pluginsEnabled')!;
  expect(row.closest('[data-config-fold]')!.querySelector('[aria-expanded="true"]')).not.toBeNull();
});

test('a second jump into an open group presses nothing in it', async () => {
  const entry = findConfigFieldById('pluginsEnabled')!;
  const changes: unknown[] = [];
  const rule = {
    id: 'rule',
    match: '',
    applyTo: [],
    type: 'bearer' as const,
    tokenEnv: '',
    usernameEnv: '',
    passwordEnv: '',
    headerName: '',
    headerValueEnv: '',
    allowInsecure: false,
  };
  function Page() {
    const { jumpToField } = useFieldJump({
      values: DEFAULT_VISUAL_VALUES,
      setActiveSection: () => {},
    });
    return createElement(
      'div',
      null,
      createElement('button', { id: 'jump', onClick: () => jumpToField(entry) }),
      createElement(SectionAdvanced, {
        values: { ...DEFAULT_VISUAL_VALUES, pluginStoreAuth: [rule] },
        disabled: false,
        onChange: (patch) => changes.push(patch),
      })
    );
  }
  const container = await mount(createElement(Page));
  const search = container.querySelector<HTMLElement>('#jump')!;
  const jump = () =>
    act(async () => {
      search.focus();
      search.click();
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
  await jump();
  const picker = container.querySelector('[data-config-fold] [aria-haspopup="listbox"]')!;
  expect(picker.getAttribute('aria-expanded')).toBe('false');
  // Caught before the list hears it: a list that opens never settles in happy-dom.
  let presses = 0;
  picker.addEventListener('click', (event) => {
    presses += 1;
    event.stopImmediatePropagation();
  });
  await jump();
  expect(presses).toBe(0);
  expect(document.activeElement).toBe(search);
  expect(changes).toEqual([]);
});

test('a save of the source without an answer is not called failed, and a refusal still is', async () => {
  const { fetchConfigSnapshot, saveConfigYaml } = configFileApi;
  const { showNotification } = useNotificationStore.getState();
  const said: string[] = [];
  useNotificationStore.setState({ showNotification: (text) => void said.push(text) });
  let answer: Error = new Error('Network Error');
  const read = async () => ({ yaml: 'debug: false\n', etag: null });
  const write = async () => {
    throw answer;
  };
  configFileApi.fetchConfigSnapshot = read;
  configFileApi.saveConfigYaml = write;

  let page!: ReturnType<typeof useConfigDocument>;
  const ok = () => ({ ok: true }) as const;
  function Page() {
    page = useConfigDocument({
      mode: 'source',
      visualDirty: false,
      visualParseError: null,
      loadVisualValuesFromYaml: ok,
      rebaseVisualValuesFromYaml: ok,
      applyVisualChangesToYaml: (yaml) => yaml,
    });
    return null;
  }
  await mount(createElement(Page));
  cleanups.push(() => {
    Object.assign(configFileApi, { fetchConfigSnapshot, saveConfigYaml });
    useNotificationStore.setState({ showNotification });
  });
  await act(async () => void (await page.loadConfig()));
  await act(async () => page.handleChange('debug: true\n'));
  await act(async () => page.handleSave());
  await act(async () => page.handleConfirmSave());
  expect(said).toEqual([expect.stringContaining('did not confirm')]);
  expect(page.content).toBe('debug: true\n');
  expect(page.sourceDirty).toBe(true);

  // Saved, but the read that shows it is refused.
  said.length = 0;
  configFileApi.saveConfigYaml = async () => {
    configFileApi.fetchConfigSnapshot = async () => {
      throw Object.assign(new Error('database is locked'), { status: 500 });
    };
  };
  await act(async () => page.handleConfirmSave());
  expect(said).toEqual([expect.stringContaining('did not confirm')]);
  configFileApi.fetchConfigSnapshot = read;
  configFileApi.saveConfigYaml = write;

  answer = Object.assign(new Error('read-only file'), { status: 500 });
  said.length = 0;
  await act(async () => page.handleConfirmSave());
  expect(said).toEqual([expect.stringContaining('read-only file')]);
});
