/** Drives the Backups page in a DOM (happy-dom), with the server's answers held back by the test. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { ReactNode } from 'react';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { TaprootApiError, taprootApi } = await import('@/services/api/taproot');
const { TaprootBackupsPage } = await import('@/features/taproot-backups/TaprootBackupsPage');
const { useNotificationStore } = await import('@/stores');
const { useBackupRuns } = await import('@/features/taproot-backups/backupRuns');
const { withApp } = await import('./helpers/withApp');

const ID = '20260115T183000Z-manual';
const OTHER = '20260114T183000Z-manual';
const backup = { id: ID, createdAt: '2026-01-15T18:30:00Z', bytes: 9, reason: 'manual', files: 2 };
const other = { ...backup, id: OTHER, createdAt: '2026-01-14T18:30:00Z' };
const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
const idle = useBackupRuns.getState();
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  useBackupRuns.setState(idle, true);
});
afterAll(leaveDom);

/** Replaces one API call. Each call waits until the test answers it. */
function held(name: 'createBackup' | 'restoreBackup') {
  const waiting: Array<{ resolve: (value: unknown) => void; reject: (error: Error) => void }> = [];
  const spy = spyOn(taprootApi, name as 'createBackup').mockImplementation(
    () => new Promise((resolve, reject) => waiting.push({ resolve, reject } as never)) as never
  );
  cleanups.push(() => spy.mockRestore());
  return { spy, waiting };
}

async function mount(
  page: ReactNode = createElement(TaprootBackupsPage),
  list: () => Promise<unknown> = async () => ({ backups: [backup, other] })
) {
  const spies = [
    spyOn(taprootApi, 'backups').mockImplementation(list as never),
    spyOn(taprootApi, 'settings').mockRejectedValue(new Error('not read')),
  ];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const show = (next: ReactNode) => act(async () => root.render(withApp(next)));
  await show(page);
  const leave = () => {
    act(() => root.unmount());
    container.remove();
  };
  cleanups.push(() => {
    if (container.isConnected) leave();
    spies.forEach((spy) => spy.mockRestore());
  });
  return { leave, show };
}

const byName = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) => (button.getAttribute('aria-label') ?? button.textContent) === name
  );
const press = (button: HTMLButtonElement) => act(async () => button.click());
const type = (field: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const askAndType = async (id = ID) => {
  await press(byName(`Restore backup ${id}`)[0]);
  await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, id);
};

test('a backup that still runs when the page is left is not started twice', async () => {
  const { spy, waiting } = held('createBackup');
  const first = await mount();
  await press(byName('Back up now')[0]);
  first.leave();
  await mount();
  await press(byName('Back up now')[0]);
  expect(spy).toHaveBeenCalledTimes(1);
  await act(async () => waiting[0].resolve(backup));
  await press(byName('Back up now')[0]);
  expect(spy).toHaveBeenCalledTimes(2);
});

test('a restore that fails after the page was left says so on return, for its own backup', async () => {
  const { spy, waiting } = held('restoreBackup');
  const first = await mount();
  await askAndType();
  await press(byName('Restore')[0]);
  await press(byName('Restore')[0]);
  expect(spy).toHaveBeenCalledTimes(1);
  first.leave();
  await act(async () =>
    waiting[0].reject(new TaprootApiError(500, 'internal', 'database is locked'))
  );
  await mount();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain(ID);
  expect(dialog.querySelector('[role="alert"]')!.textContent).toBe(
    'Restore failed: database is locked'
  );
});

test('an answer that does not say what happened is not a success', async () => {
  const { waiting } = held('restoreBackup');
  await mount();
  await askAndType();
  await press(byName('Restore')[0]);
  await act(async () => waiting[0].resolve({}));
  expect(document.body.textContent).not.toContain('Backup restored');
  expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent).toContain(
    'did not say what changed'
  );
});

test('a lost answer is not called a failure: a backup or a restore may be done', async () => {
  const lost = new TypeError('Failed to fetch');
  const [backups, restores] = [held('createBackup'), held('restoreBackup')];
  const notices: string[] = [];
  const { showNotification } = useNotificationStore.getState();
  useNotificationStore.setState({ showNotification: (notice) => void notices.push(notice) });
  cleanups.push(() => useNotificationStore.setState({ showNotification }));
  await mount();
  await press(byName('Back up now')[0]);
  await act(async () => backups.waiting[0].reject(lost));
  expect(notices).toEqual([expect.stringContaining('did not say what changed')]);
  await askAndType();
  await press(byName('Restore')[0]);
  await act(async () => restores.waiting[0].reject(lost));
  expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent).toContain(
    'did not say what changed'
  );
});

test('leaving the page closes a question that was not answered', async () => {
  const first = await mount();
  await askAndType();
  first.leave();
  await mount();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

const done = (restart: 'manual' | 'scheduled') => ({
  restored: true,
  preRestoreBackupId: '20260115T190000Z-pre-restore',
  restart,
  message: 'Restored.',
});
const status = () =>
  [...document.querySelectorAll('.pg-callout')]
    .map((callout) => callout.textContent)
    .find((text) => text?.includes('Backup restored')) ?? null;

test('a restore names its backup, and one that fails later leaves no older success', async () => {
  const { waiting } = held('restoreBackup');
  const first = await mount();
  await askAndType();
  await press(byName('Restore')[0]);
  await act(async () => waiting[0].resolve(done('manual')));
  expect(status()).toContain(ID);
  first.leave();
  await mount();
  expect(status()).toContain(ID);
  await askAndType(OTHER);
  await press(byName('Restore')[0]);
  await act(async () =>
    waiting[1].reject(new TaprootApiError(500, 'internal', 'database is locked'))
  );
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain(OTHER);
  await press(byName('Cancel')[0]);
  expect(status()).toBeNull();
});

test('a later restore takes the place of an earlier one, and its probes are its own', async () => {
  const { waiting } = held('restoreBackup');
  await mount();
  const probes: Array<() => void> = [];
  const timers = spyOn(window, 'setTimeout').mockImplementation(((run: () => void) => {
    probes.push(run);
    return 0;
  }) as never);
  cleanups.unshift(() => timers.mockRestore());
  const answers: Array<(value: unknown) => void> = [];
  await askAndType();
  await press(byName('Restore')[0]);
  await act(async () => waiting[0].resolve(done('scheduled')));
  spyOn(taprootApi, 'backups').mockImplementation(
    () => new Promise((resolve) => answers.push(resolve as never)) as never
  );
  // The first restore's server is asked, and answers only after a second restore.
  for (const probe of probes.splice(0)) probe();
  const asked = answers.splice(0);
  expect(asked.length).toBeGreaterThan(0);
  await askAndType(OTHER);
  await press(byName('Restore')[0]);
  await act(async () => waiting[1].resolve(done('scheduled')));
  expect(status()).toContain(OTHER);
  expect(status()).not.toContain(ID);
  await act(async () => asked.forEach((answer) => answer({ backups: [backup, other] })));
  expect(useBackupRuns.getState().done?.watch?.probes).toBe(0);
});

test('a lockout is overridden only by the second question, for the id that is typed', async () => {
  const { spy, waiting } = held('restoreBackup');
  await mount();
  await askAndType();
  await press(byName('Restore')[0]);
  const overrides = () => spy.mock.calls.map((call) => (call as never[])[1]?.['allowLockout']);
  expect(overrides()).toEqual([false]);
  const lockout = () => new TaprootApiError(409, 'would_lock_out', 'This would lock you out.');
  await act(async () => waiting[0].reject(lockout()));
  expect(byName('Restore')).toHaveLength(0);
  // Typing again takes the answer back, so the server is asked first once more.
  const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
  await type(field, ID.slice(0, -1));
  expect(byName('Restore anyway')).toHaveLength(0);
  await type(field, ID);
  await press(byName('Restore')[0]);
  expect(overrides()).toEqual([false, false]);
  await act(async () => waiting[1].reject(lockout()));
  await press(byName('Restore anyway')[0]);
  expect(overrides()).toEqual([false, false, true]);
  expect(spy.mock.calls.every((call) => (call as unknown[])[0] === ID)).toBe(true);
});

test('a refusal that comes while the page slides out is there on return, and in a notice', async () => {
  const { waiting } = held('restoreBackup');
  const layers = await import('@/components/common/PageTransitionLayer');
  const layer = (status: 'current' | 'exiting') =>
    createElement(
      layers.PageTransitionLayerContext.Provider,
      { value: layers.PAGE_TRANSITION_LAYER_CONTEXT_VALUES[status] },
      createElement(TaprootBackupsPage)
    );
  const notices: unknown[][] = [];
  const { showNotification } = useNotificationStore.getState();
  useNotificationStore.setState({ showNotification: (...notice) => void notices.push(notice) });
  cleanups.push(() => useNotificationStore.setState({ showNotification }));
  const first = await mount(layer('current'));
  await askAndType();
  await press(byName('Restore')[0]);
  await first.show(layer('exiting'));
  await act(async () =>
    waiting[0].reject(new TaprootApiError(500, 'internal', 'database is locked'))
  );
  expect(notices).toEqual([[`${ID}: Restore failed: database is locked`, 'error']]);
  first.leave();
  const second = await mount();
  const refusal = () => document.querySelector('[role="dialog"] [role="alert"]');
  expect(refusal()!.textContent).toBe('Restore failed: database is locked');
  // Leaving is not reading it. Closing it is.
  second.leave();
  const third = await mount();
  expect(refusal()).not.toBeNull();
  await press(byName('Cancel')[0]);
  third.leave();
  await mount();
  expect(refusal()).toBeNull();
});

test('a hidden tab does not ask whether the server is back', async () => {
  const { waiting } = held('restoreBackup');
  await mount();
  await askAndType();
  await press(byName('Restore')[0]);
  let hidden = true;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  const timers: number[] = [];
  const timeouts = spyOn(window, 'setTimeout').mockImplementation(((_: unknown, ms: number) => {
    if (ms === 2000) timers.push(ms);
    return 0;
  }) as never);
  cleanups.unshift(() => {
    delete (document as { visibilityState?: string }).visibilityState;
    timeouts.mockRestore();
  });
  await act(async () => waiting[0].resolve(done('scheduled')));
  expect(timers).toHaveLength(0);
  hidden = false;
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(timers).toHaveLength(1);
});

test('the list comes also when a backup was refused before the list was here', async () => {
  const { waiting } = held('createBackup');
  const lists: Array<(value: unknown) => void> = [];
  await mount(undefined, () => new Promise((resolve) => lists.push(resolve)));
  await press(byName('Back up now')[0]);
  await act(async () => waiting[0].reject(new TaprootApiError(500, 'internal', 'disk full')));
  expect(lists).toHaveLength(2);
  await act(async () => lists.forEach((answer) => answer({ backups: [backup] })));
  expect(byName(`Restore backup ${ID}`)).toHaveLength(1);
});

test('a list or a result without its fields is said to be unreadable', async () => {
  const { waiting } = held('restoreBackup');
  const first = await mount();
  await askAndType();
  await press(byName('Restore')[0]);
  await act(async () => waiting[0].resolve({ restored: true }));
  expect(status()).toBeNull();
  expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent).toContain(
    'did not say what changed'
  );
  await press(byName('Cancel')[0]);
  first.leave();
  await mount(undefined, async () => ({ backups: [{}] }));
  expect(document.body.textContent).toContain('The answer could not be read.');
  await mount(undefined, async () => ({}));
  expect(document.body.textContent).toContain('The answer could not be read.');
});
