/**
 * Drives the frame around every page in a DOM (happy-dom): the sidebar, the strip, and the toasts
 * and confirmations that pages open through `useNotificationStore`, which Pergola draws.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
// No page gets an answer here: only the frame around them is looked at.
const realFetch = globalThis.fetch;
globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch;
window.XMLHttpRequest.prototype.send = () => {};

const { act, createElement, Fragment, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { cancelConfirm, clearToasts, Dialog } = await import('pergola');
await import('@/i18n');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { MainLayout } = await import('@/components/layout/MainLayout');
const { useNotificationStore, usePrivacyStore, useThemeStore } = await import('@/stores');
const { useAttentionStore } = await import('@/stores/useAttentionStore');
const { DEMO_ATTENTION } = await import('@/stores/demoAttention');
const { claimPageFreshness } = await import('@/hooks/usePageFreshness');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  globalThis.fetch = realFetch;
  GlobalRegistrator.unregister();
});

let unmount = () => {};
const mount = async (element: ReturnType<typeof createElement>, path = '/') => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(withApp(element, path)));
  unmount = () => {
    act(() => root.unmount());
    host.remove();
    unmount = () => {};
  };
  return host;
};
afterEach(() => {
  act(() => {
    clearToasts();
    cancelConfirm();
    useNotificationStore.getState().hideConfirmation();
    useAttentionStore.getState().clearAttention();
    usePrivacyStore.setState({ showEmails: false });
  });
  unmount();
  localStorage.clear();
});

const buttons = (root: ParentNode = document) => [
  ...root.querySelectorAll<HTMLElement>('button, a[href]'),
];
const button = (name: string, root?: ParentNode) =>
  buttons(root).find((el) => (el.getAttribute('aria-label') ?? el.textContent) === name)!;
const press = (el: Element) => act(async () => (el as HTMLElement).click());
const key = (init: KeyboardEventInit, target: EventTarget = document.body) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    );
  });
const toasts = () => [...document.querySelectorAll('.pg-toast')].map((el) => el.textContent);
const question = () => document.querySelector<HTMLElement>('[role="alertdialog"][data-open]');
const { showNotification, showConfirmation } = useNotificationStore.getState();

describe('the sidebar', () => {
  test('has its groups, one current link, and badges whose meaning is in the link', async () => {
    const host = await mount(createElement(MainLayout), '/usage');
    act(() => useAttentionStore.getState().setAttention(DEMO_ATTENTION));
    const nav = host.querySelector('nav[aria-label="Main"]')!;
    expect([...nav.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Observe',
      'Server',
    ]);
    const current = [...nav.querySelectorAll('[aria-current="page"]')];
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/usage']);
    const accounts = nav.querySelector('a[href="/accounts"]')!;
    expect(accounts.querySelector('.pg-sr-only')!.textContent).toBe('1 account needs you');
    expect(accounts.querySelector('.pg-nav-badge')!.getAttribute('aria-hidden')).toBe('true');
    // The number of all that needs the user, not only of the red badges.
    expect(button('Open navigation, 3 items need you')).toBeDefined();
    expect(host.textContent).toContain('taproot 0.0.0-test');
  });

  test("the phone's menu button shows and says all that needs the user, red or not", async () => {
    const host = await mount(createElement(MainLayout), '/usage');
    const menu = () => host.querySelector('.pg-strip-menu button')!;
    const shown = () => host.querySelector('.pg-strip-menu .pg-nav-badge')?.textContent;
    act(() => useAttentionStore.getState().setAttention(DEMO_ATTENTION));
    expect(shown()).toBe('3');
    const access = { severity: 'info' as const, count: 1, label: '1 access request' };
    act(() => useAttentionStore.getState().setAttention({ badges: { access }, count: 1 }));
    expect(shown()).toBe('1');
    expect(menu().getAttribute('aria-label')).toBe('Open navigation, 1 item needs you');
    // The link keeps its own quiet tone.
    expect(host.querySelector('a[href="/access"] .pg-nav-badge')!.getAttribute('data-tone')).toBe(
      'info'
    );
    act(() => useAttentionStore.getState().clearAttention());
    expect(shown()).toBeUndefined();
    expect(menu().getAttribute('aria-label')).toBe('Open navigation');
  });

  test('folds on Ctrl+B, but not in a text field or behind a dialog', async () => {
    const host = await mount(
      createElement(
        Fragment,
        null,
        createElement(MainLayout),
        createElement('input', { id: 'field' })
      )
    );
    const folded = () => host.querySelector('.pg-shell')!.hasAttribute('data-collapsed');
    await key({ key: 'b', ctrlKey: true }, host.querySelector('#field')!);
    expect(folded()).toBe(false);
    await key({ key: 'b', ctrlKey: true });
    expect(folded()).toBe(true);
    expect(localStorage.getItem('taproot.sidebar-collapsed')).toBe('true');
    await key({ key: 'b', metaKey: true });
    expect(folded()).toBe(false);
    unmount();

    const behind = await mount(
      createElement(
        Fragment,
        null,
        createElement(MainLayout),
        createElement(Dialog, { open: true, title: 'Edit', onClose: () => {}, children: 'x' })
      )
    );
    await key({ key: 'b', ctrlKey: true });
    expect(behind.querySelector('.pg-shell')!.hasAttribute('data-collapsed')).toBe(false);
  });

  test('the theme button keeps the key of old, and pages that read the store follow', async () => {
    localStorage.setItem('cli-proxy-theme', JSON.stringify({ state: { theme: 'light' } }));
    await mount(createElement(MainLayout));
    const { dataset } = document.documentElement;
    expect([dataset.theme, dataset.pgMode]).toEqual(['light', 'light']);
    await press(button('Theme: Light'));
    await press(button('Theme: Follow system'));
    expect([dataset.theme, dataset.pgMode]).toEqual(['dark', 'dark']);
    expect(localStorage.getItem('cli-proxy-theme')).toBe('dark');
    expect(useThemeStore.getState().resolvedTheme).toBe('dark');
    await press(button('Theme: Dark'));
    expect(useThemeStore.getState().resolvedTheme).toBe('light');
  });
});

describe('the strip', () => {
  test('names the page, holds Refresh All, and shows the stamp a page claims', async () => {
    const host = await mount(createElement(MainLayout), '/backups');
    const strip = () => host.querySelector('.pg-strip')!;
    expect(strip().querySelector('.pg-strip-title')!.textContent).toBe('Backups');
    expect(document.title).toBe('Backups · Taproot');
    expect(button('Refresh All', strip())).toBeDefined();
    expect(strip().querySelector('.pg-updated')).toBeNull();
    let release = () => {};
    act(() => {
      release = claimPageFreshness(Symbol('page'), { updatedAt: Date.now(), intervalMs: 30_000 });
    });
    expect(strip().querySelector('.pg-strip-time')!.textContent).toContain('refreshes every 30 s');
    act(() => release());
  });
});

describe('toasts', () => {
  test('open from anywhere, and hide or show an address in one that is already open', async () => {
    await mount(createElement(AppNotices));
    act(() => showNotification('alice@example.com was refused', 'error'));
    expect(toasts()).toEqual(['a•••e@e•••.com was refused']);
    expect(
      document.querySelector('.pg-toast [role="alert"], .pg-toast[role="alert"]')
    ).toBeTruthy();
    act(() => usePrivacyStore.getState().toggleShowEmails());
    expect(toasts()).toEqual(['alice@example.com was refused']);
    act(() => usePrivacyStore.getState().toggleShowEmails());
    expect(document.body.innerHTML).not.toContain('alice@example.com');
  });

  test('the same words again take the place of the toast that has them', async () => {
    await mount(createElement(AppNotices));
    act(() => {
      showNotification('Refresh failed', 'error');
      showNotification('Refresh failed', 'error');
      showNotification('Refresh failed');
    });
    expect(toasts()).toHaveLength(2);
  });
});

describe('confirmations', () => {
  test('mask their words, start on Cancel, and tell the caller when declined', async () => {
    await mount(createElement(AppNotices));
    const calls: string[] = [];
    act(() =>
      showConfirmation({
        title: 'Delete alice@example.com?',
        message: 'claude-1a2b3c4d-alice@example.com.json goes.',
        variant: 'danger',
        confirmText: 'Delete',
        onConfirm: () => void calls.push('confirmed'),
        onCancel: () => void calls.push('declined'),
      })
    );
    expect(question()!.textContent).not.toContain('alice@example.com');
    expect(document.activeElement).toBe(button('Cancel', question()!));
    await key({ key: 'Escape' });
    expect(question()).toBeNull();
    expect(calls).toEqual(['declined']);
  });

  test('stay open with the reason when the work fails, and close when it is done', async () => {
    await mount(createElement(AppNotices));
    let fail = true;
    act(() =>
      showConfirmation({
        message: 'Sure?',
        confirmText: 'Go',
        onConfirm: async () => {
          if (fail) throw new Error('bob@example.com is locked');
        },
      })
    );
    await press(button('Go'));
    expect(question()!.textContent).toContain('is locked');
    expect(question()!.textContent).not.toContain('bob@example.com');
    fail = false;
    await press(button('Go'));
    expect(question()).toBeNull();
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
  });

  test('a question that an answer asks stays open, with nothing of the first', async () => {
    await mount(createElement(AppNotices));
    act(() =>
      showConfirmation({
        message: 'First?',
        confirmText: 'Go on',
        onConfirm: () =>
          showConfirmation({ message: 'Second?', confirmText: 'Really', onConfirm: () => {} }),
      })
    );
    await press(button('Go on'));
    expect(question()!.textContent).toContain('Second?');
    expect(button('Really').getAttribute('aria-busy')).toBeNull();
  });

  test('over a dialog, Escape answers the question only', async () => {
    let closed = 0;
    // The page may draw it anew at any moment, with another function to call.
    function Editor() {
      const [open, setOpen] = useState(true);
      return createElement(Dialog, {
        open,
        title: 'Edit',
        onClose: () => {
          closed++;
          setOpen(false);
        },
        children: 'x',
      });
    }
    await mount(createElement(Fragment, null, createElement(Editor), createElement(AppNotices)));
    act(() => showConfirmation({ message: 'Discard?', onConfirm: () => {} }));
    expect(question()).not.toBeNull();
    await key({ key: 'Escape' });
    expect(question()).toBeNull();
    expect(closed).toBe(0);
    await key({ key: 'Escape' });
    expect(closed).toBe(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
