/** Leaves a page with unsaved changes in a DOM (happy-dom), more than once at a time. */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { installEditedHashGuard, useUnsavedChangesGuard } =
  await import('@/hooks/useUnsavedChangesGuard');
const { useNotificationStore } = await import('@/stores');
const { createApp } = await import('./helpers/withAppRouter');

installEditedHashGuard(window);

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

const dialog = {
  title: 'Unsaved',
  message: 'Leave the page?',
  confirmText: 'Leave',
  cancelText: 'Stay',
};
function Editor() {
  const { leaveAfterSave } = useUnsavedChangesGuard({ shouldBlock: true, dialog });
  const onClick = () => leaveAfterSave(() => void router.navigate('/list'));
  return createElement('button', { onClick }, 'Finish saving');
}

let router: ReturnType<typeof createApp>['router'];
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const go = async (to: string | -1) => {
  await act(async () => void (to === -1 ? router.navigate(-1) : router.navigate(to)));
  await settle();
};
/** From System through Accounts to the editor. */
const open = async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const app = createApp(
    {
      '/system': 'System',
      '/accounts': 'Accounts',
      '/backups': 'Backups',
      '/list': 'List',
      '/editor': createElement(Editor),
    },
    ['/system']
  );
  router = app.router;
  await act(async () => root.render(app.element));
  await go('/accounts');
  await go('/editor');
};
const at = () => router.state.location.pathname;
const questions = () => document.querySelectorAll('[role="alertdialog"]').length;
const answer = async (name: 'Leave' | 'Stay' | 'Finish saving') => {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent === name);
  await act(async () => button!.click());
  await settle();
};

test('a second way out keeps the one question, and Leave takes the later one', async () => {
  await open();
  await go('/backups');
  const { id } = useNotificationStore.getState().confirmation;
  await go(-1);
  expect(questions()).toBe(1);
  expect(useNotificationStore.getState().confirmation.id).toBe(id);
  expect(at()).toBe('/editor');
  await answer('Leave');
  expect(at()).toBe('/accounts');
  expect(questions()).toBe(0);
});

test('Stay drops both, and the next way out is asked about again', async () => {
  await open();
  await go(-1);
  await go('/backups');
  await answer('Stay');
  expect(at()).toBe('/editor');
  expect(questions()).toBe(0);
  await go('/system');
  expect(questions()).toBe(1);
  await answer('Leave');
  expect(at()).toBe('/system');
});

test('another question in its place means staying', async () => {
  await open();
  await go('/backups');
  await act(
    async () =>
      void useNotificationStore.getState().showConfirmation({ message: 'Other', onConfirm() {} })
  );
  expect(questions()).toBe(1);
  expect([...router.state.blockers.values()].map(({ state }) => state)).toEqual(['unblocked']);
  expect(at()).toBe('/editor');
});

test('a save that ends under the question takes the way that was chosen', async () => {
  await open();
  await go('/backups');
  await answer('Finish saving');
  expect(at()).toBe('/backups');
  expect(questions()).toBe(0);
});

describe('an edited address', () => {
  const edit = async (to: string) => {
    await act(async () => {
      window.history.pushState(null, '', `#${to}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await settle();
    expect(questions()).toBe(1);
    expect(at()).toBe('/editor');
  };

  test('is where a save that ends under its question goes, as after a click', async () => {
    await open();
    await edit('/system');
    await answer('Finish saving');
    expect(at()).toBe('/system');
    expect(questions()).toBe(0);
  });

  test.each([
    ['a click and then an address', ['/backups', '#/system'], '/system'],
    ['an address and then a click', ['#/system', '/backups'], '/backups'],
    ['two addresses', ['#/system', '#/accounts'], '/accounts'],
  ])('of %s the later one counts', async (_, ways, expected) => {
    for (const how of ['Finish saving', 'Leave'] as const) {
      await open();
      for (const way of ways) await (way.startsWith('#') ? edit(way.slice(1)) : go(way));
      await answer(how);
      expect(at()).toBe(expected);
      expect(questions()).toBe(0);
      cleanups.splice(0).forEach((cleanup) => cleanup());
    }
  });

  test('that was declined is forgotten', async () => {
    await open();
    await edit('/system');
    await answer('Stay');
    await answer('Finish saving');
    expect(at()).toBe('/list');
  });
});
