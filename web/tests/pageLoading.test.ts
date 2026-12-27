/** A page's code: drawn at once when it is there, and with a placeholder while it is not. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
const realFetch = globalThis.fetch;
globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch;
window.XMLHttpRequest.prototype.send = () => {};

const { act, createElement } = await import('react');
const { flushSync } = await import('react-dom');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { MainRoutes } = await import('@/router/MainRoutes');
const { loadPage, loadedPage } = await import('@/router/pageImports');
const { createApp } = await import('./helpers/withAppRouter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  globalThis.fetch = realFetch;
  GlobalRegistrator.unregister();
});

/** What the page's heading says right after the first draw, and once its code has come. */
async function open(path: string) {
  const { element } = createApp({ '/*': createElement(MainRoutes) }, [path]);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const heading = () => host.querySelector('h1')?.textContent ?? null;
  actGlobal.IS_REACT_ACT_ENVIRONMENT = false;
  flushSync(() => root.render(element));
  const first = heading();
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
  const later = heading();
  await act(async () => root.unmount());
  host.remove();
  return { first, later };
}

describe('opening a page', () => {
  test('waits for its code the first time', async () => {
    expect(loadedPage('system')).toBeUndefined();
    expect(await open('/system')).toEqual({ first: null, later: 'System' });
  });

  test('draws one whose code is there at once', async () => {
    expect(loadedPage('system')).toBeDefined();
    expect(await open('/system')).toEqual({ first: 'System', later: 'System' });
    await loadPage('settings');
    expect((await open('/settings')).first).toBe('Settings');
  });

  /**
   * After an upgrade a page's code may be gone, and the tab reloads itself once for it. The marker
   * that stops a second reload goes as soon as any page has loaded, or the next upgrade would end
   * in an error page.
   */
  test('allows the next reload after an upgrade, however the page was drawn', async () => {
    const MARKER = 'taproot.reloadedForChunk';
    for (const isThere of [false, true]) {
      expect(loadedPage('backups') !== undefined).toBe(isThere);
      sessionStorage.setItem(MARKER, '1');
      await open('/backups');
      expect(sessionStorage.getItem(MARKER)).toBeNull();
    }
  });
});
