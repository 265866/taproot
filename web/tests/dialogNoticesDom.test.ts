/** What a dialog says of the notices that come while it is open, over the real toasts. */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement, Fragment } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { clearToasts, isLayerOpen } = await import('pergola');
const { Dialog } = await import('@/components/common/Dialog');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { usePopover } = await import('@/hooks/usePopover');
const { useNotificationStore } = await import('@/stores');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
let unmount = () => {};
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  unmount();
  act(() => clearToasts());
});
afterAll(leaveDom);

const say = (
  ...notice: Parameters<ReturnType<typeof useNotificationStore.getState>['showNotification']>
) => act(async () => useNotificationStore.getState().showNotification(...notice));
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const inDialog = () => document.querySelector('.pg-dialog-status')?.textContent ?? '';
const toasts = () => [...document.querySelectorAll('.pg-toast')].map((el) => el.textContent).join();

async function mount() {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const show = (open: boolean) =>
    act(async () =>
      root.render(
        withApp(
          createElement(
            Fragment,
            null,
            createElement(AppNotices),
            createElement(Dialog, { open, title: 'Manage', onClose: () => {} }, 'Settings')
          )
        )
      )
    );
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  await show(false);
  return show;
}

test('a dialog says what is not a failure, which no toast does under it', async () => {
  const show = await mount();
  await say('Before it opened', 'warning');
  await show(true);
  expect(inDialog()).toBe('');
  await say('The server did not confirm it.', 'warning');
  expect(inDialog()).toContain('did not confirm it');
  expect(toasts()).toBe('');
  await say('Copied', 'success', 30);
  expect(inDialog()).toContain('Copied');
  // A failure is a toast over the dialog.
  await say('Update failed', 'error');
  expect(inDialog()).toBe('');
  expect(toasts()).toContain('Update failed');
});

test('what was read in the dialog does not come again, and the rest does', async () => {
  const show = await mount();
  await show(true);
  await say('Copied', 'success', 30);
  await wait(60);
  expect(inDialog()).toBe('');
  await say('Closed by hand', 'warning');
  await act(async () => document.querySelector<HTMLElement>('.pg-dialog-status button')!.click());
  expect(inDialog()).toBe('');
  await say('Saved', 'success');
  await show(false);
  expect(toasts()).toContain('Saved');
  expect(toasts()).not.toContain('Copied');
  expect(toasts()).not.toContain('Closed by hand');
});

test('a notice in a dialog keeps its time while the browser tab is hidden', async () => {
  const show = await mount();
  await show(true);
  const look = (hidden: boolean) =>
    act(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  try {
    await look(true);
    await say('Saved', 'success', 30);
    await wait(60);
    expect(inDialog()).toContain('Saved');
    await look(false);
    expect(inDialog()).toContain('Saved');
    await wait(60);
    expect(inDialog()).toBe('');
  } finally {
    Reflect.deleteProperty(document, 'hidden');
  }
});

test('toasts wait for an open panel of the page', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const Panel = ({ open }: { open: boolean }) => {
    usePopover({ open });
    return null;
  };
  const show = (open: boolean) =>
    act(async () =>
      root.render(
        withApp(
          createElement(Fragment, null, createElement(AppNotices), createElement(Panel, { open }))
        )
      )
    );
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  await show(true);
  expect(isLayerOpen()).toBe(true);
  await say('Refresh failed', 'error');
  expect(toasts()).toBe('');
  await show(false);
  expect(toasts()).toContain('Refresh failed');
});
