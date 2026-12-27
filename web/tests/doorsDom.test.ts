/** Works the two forms in front of the dashboard: the setup code, and asking for access. */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { ConnectionGateView } = await import('@/router/ConnectionGate');
const { TaprootApiError } = await import('@/services/api/taproot');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

/** The gate as this device meets it, on a server that answers when it is told to. */
async function open(claimable: boolean) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const sent: { text: string; answer: () => void; refuse: (error: Error) => void }[] = [];
  const server = (text: string) =>
    new Promise((resolve, refuse) => sent.push({ text, answer: () => resolve({}), refuse }));
  let entered = 0;
  await act(async () =>
    root.render(
      withApp(
        createElement(ConnectionGateView, {
          status: 'error',
          failure: 'not_admin',
          device: {
            node: 'laptop',
            login: '',
            proxy: false,
            requested: false,
            unclaimed: claimable,
            claimable,
          } as never,
          defaultName: 'Laptop',
          onRetry: () => {},
          onClaimed: () => void entered++,
          claim: server,
          requestAccess: server,
          children: createElement('main'),
        })
      )
    )
  );
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const field = () => container.querySelector('input')!;
  const button = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  return {
    container,
    sent,
    entered: () => entered,
    button,
    type: (value: string) =>
      act(async () => {
        const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
        set!.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      }),
    /** The button, and Enter in the field, which asks the form without it. */
    submit: async () => {
      await act(async () => button().click());
      await act(async () => {
        container
          .querySelector('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
    },
    alert: () => container.querySelector('[role="alert"]')?.textContent ?? null,
  };
}

const refusal = (message: string) => new TaprootApiError(500, 'internal', message);

describe('the setup code', () => {
  test('is not sent before it is complete', async () => {
    const door = await open(true);
    await door.submit();
    for (const code of ['7KQ4', '7KQ4-M2X']) {
      await door.type(code);
      expect(door.button().getAttribute('aria-disabled')).toBe('true');
      await door.submit();
    }
    expect(door.sent).toEqual([]);
    await door.type('7KQ4-M2XD');
    expect(door.button().getAttribute('aria-disabled')).toBeNull();
    await door.submit();
    expect(door.sent.map(({ text }) => text)).toEqual(['7KQ4-M2XD']);
  });

  test('is sent once however often it is pressed, and opens the dashboard once', async () => {
    const door = await open(true);
    await door.type('7KQ4-M2XD');
    await door.submit();
    await door.submit();
    expect(door.sent).toHaveLength(1);
    expect(door.entered()).toBe(0);
    await act(async () => door.sent[0].answer());
    expect(door.entered()).toBe(1);
  });

  test('can be sent again after a refusal, which is shown without an email', async () => {
    const door = await open(true);
    await door.type('7KQ4-M2XD');
    await door.submit();
    await act(async () => door.sent[0].refuse(refusal('no room for alice@example.com')));
    expect(door.alert()).toContain('no room for');
    expect(door.alert()).not.toContain('alice@example.com');
    expect(door.entered()).toBe(0);
    await door.submit();
    expect(door.sent).toHaveLength(2);
    expect(door.alert()).toBeNull();
  });
});

describe('asking for access', () => {
  test('is sent once however often it is pressed', async () => {
    const door = await open(false);
    await door.type('Desk');
    await door.submit();
    await door.submit();
    expect(door.sent.map(({ text }) => text)).toEqual(['Desk']);
    await act(async () => door.sent[0].answer());
    expect(door.container.querySelector('form')).toBeNull();
    expect(door.container.querySelector('[role="status"]')).not.toBeNull();
  });

  test('says why it was refused, and can be sent again', async () => {
    const door = await open(false);
    await door.submit();
    await act(async () => door.sent[0].refuse(refusal('no room for alice@example.com')));
    expect(door.alert()).toContain('no room for');
    expect(door.alert()).not.toContain('alice@example.com');
    await door.submit();
    expect(door.sent).toHaveLength(2);
  });
});
