/** Drives the Access page in a DOM (happy-dom) against a small server that two people use. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { AccessDevices, TaprootSettingsUpdate } from '@/services/api/taproot';
import { danaRequest, data, onDesktop } from './fixtures/accessDevices';

const NativeResponse = Response;
GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { taprootApi, TaprootApiError } = await import('@/services/api/taproot');
const { TaprootAccessPage } = await import('@/features/taproot-access/TaprootAccessPage');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { createApp } = await import('./helpers/withAppRouter');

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

type AccessUpdate = NonNullable<TaprootSettingsUpdate['access']>;

/** The server's lists, which both people change, and what this page sent. */
function serve(start: AccessDevices) {
  let lists = structuredClone(start);
  let version = 0;
  const calls: string[] = [];
  const sent: AccessUpdate[] = [];
  /** Holds the next save's answer, after the server took it. */
  let hold: Promise<void> | null = null;
  /** Loses the next save before it arrives. */
  let lost = false;
  /** Changes the next save's answer. */
  let spoil: ((answer: { version?: string; devices?: unknown[] }) => void) | null = null;
  const change = (patch: (lists: AccessDevices) => void) => {
    lists = structuredClone(lists);
    patch(lists);
    lists.version = `v${++version}`;
  };
  const access = () => ({
    enabled: true,
    version: lists.version,
    devices: lists.devices
      .filter((d) => !d.server && (d.proxy || d.admin))
      .map(({ id, name, label, proxy, admin }) => ({ id, name, label, proxy, admin })),
    addresses: lists.addresses,
  });
  const put = async ({ access: update }: { access: AccessUpdate }) => {
    sent.push(update);
    calls.push('save');
    if (lost) {
      lost = false;
      throw new TypeError('Failed to fetch');
    }
    if (update.version !== undefined && update.version !== lists.version) {
      throw new TaprootApiError(409, 'access_changed', 'Access changed.');
    }
    change((next) => {
      const grants = update.devices ?? [
        ...access().devices,
        ...(update.device ? [update.device] : []),
      ];
      const byId = new Map(grants.map((grant) => [grant.id, grant]));
      for (const device of next.devices) {
        const grant = byId.get(device.id);
        if (!device.server) {
          device.proxy = grant?.proxy ?? false;
          device.admin = grant?.admin ?? false;
          device.label = grant?.label ?? '';
        }
      }
      if (update.addresses) next.addresses = update.addresses;
    });
    const answer: { access: Partial<ReturnType<typeof access>> } = { access: access() };
    spoil?.(answer.access);
    spoil = null;
    await hold;
    return answer;
  };
  const close = (name: 'allow' | 'deny') => async (id: string) => {
    calls.push(`${name} ${id}`);
    change((next) => {
      next.requests = next.requests.filter((request) => request.nodeId !== id);
    });
    return name === 'allow' ? { allowed: true } : { dismissed: true };
  };
  const spies = [
    // The page reads the lists as they come, to see whether they are whole.
    spyOn(globalThis, 'fetch').mockImplementation(
      (async () => new NativeResponse(JSON.stringify(lists))) as never
    ),
    spyOn(taprootApi, 'me').mockResolvedValue(onDesktop),
    spyOn(taprootApi, 'putSettings').mockImplementation(put as never),
    spyOn(taprootApi, 'allowRequest').mockImplementation(close('allow') as never),
    spyOn(taprootApi, 'dismissRequest').mockImplementation(close('deny') as never),
  ];
  cleanups.push(() => spies.forEach((spy) => spy.mockRestore()));
  const has = (id: string) => {
    const { proxy, admin } = lists.devices.find((d) => d.id === id)!;
    return { proxy, admin };
  };
  return {
    calls,
    sent,
    has,
    change,
    loseNext: () => (lost = true),
    spoilNextAnswer: (run: NonNullable<typeof spoil>) => (spoil = run),
    holdAnswers: () => {
      let release = () => {};
      hold = new Promise((resolve) => (release = resolve));
      return () => act(async () => release());
    },
  };
}

async function mount() {
  const { element, router } = createApp({ '/access': createElement(TaprootAccessPage) }, [
    '/access',
  ]);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  cleanups.unshift(() => {
    act(() => root.unmount());
    container.remove();
  });
  return { container, router };
}

const named = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) =>
      !button.closest('[inert]') &&
      (button.getAttribute('aria-label') ?? button.textContent) === name
  );
const press = (name: string) => act(async () => named(name)[0].click());
const isOn = (name: string) => named(name)[0].getAttribute('aria-checked') === 'true';

const workRequest = { ...danaRequest, nodeId: 'nWORKCNTRL', name: 'Work', login: 'alice@github' };
const twoRequests: AccessDevices = { ...data, requests: [danaRequest, workRequest] };

test('Allow gives access to the device whose form it is in, and closes that request', async () => {
  const server = serve(twoRequests);
  await mount();
  await press('Allow Work');
  const form = document.querySelector<HTMLFormElement>('form[aria-label="Allow Work"]')!;
  await act(async () => form.requestSubmit());
  expect(server.sent).toEqual([
    {
      device: {
        id: 'nWORKCNTRL',
        name: 'alice-work-laptop',
        label: 'Work',
        proxy: true,
        admin: false,
      },
    },
  ]);
  expect(server.calls).toEqual(['save', 'allow nWORKCNTRL']);
  expect(server.has('nDANA0001CNTRL')).toEqual({ proxy: false, admin: false });
  expect(named("Allow Dana's PC")).toHaveLength(1);
});

test('Deny closes the request it is on, and gives nothing', async () => {
  const server = serve(twoRequests);
  await mount();
  await press("Deny Dana's PC");
  expect(server.calls).toEqual(['deny nDANA0001CNTRL']);
  expect(named('Allow Work')).toHaveLength(1);
});

const refresh = () => act(async () => void (await triggerHeaderRefresh()));

test('access the other person took away stays away, whatever this page saves next', async () => {
  const server = serve(data);
  await mount();
  await press('Proxy for alice-work-laptop');
  const answer = server.holdAnswers();
  await press('Save');
  expect(server.has('nWORKCNTRL').proxy).toBe(true);
  // The other person takes it back before the answer is here, and this page reads that.
  server.change((lists) => {
    lists.devices.find((d) => d.id === 'nWORKCNTRL')!.proxy = false;
  });
  await refresh();
  await answer();
  expect(isOn('Proxy for alice-work-laptop')).toBe(false);
  expect(named('Save')).toHaveLength(0);
  // Another change is saved alone.
  await press('Proxy for bob-laptop');
  await press('Save');
  expect(server.has('nBOBCNTRL').proxy).toBe(false);
  expect(server.has('nWORKCNTRL').proxy).toBe(false);
});

test('a permission turned on for a device that changed meanwhile asks in its row', async () => {
  const server = serve(data);
  await mount();
  await press('Admin for bob-laptop');
  server.change((lists) => {
    lists.devices.find((d) => d.id === 'nBOBCNTRL')!.proxy = false;
  });
  // Saved from the lists as they were, it is refused, and the page reads again.
  await press('Save');
  expect(server.has('nBOBCNTRL')).toEqual({ proxy: false, admin: false });
  expect(isOn('Admin for bob-laptop')).toBe(false);
  expect(document.body.textContent).toContain(
    'Somebody else turned off Proxy after you turned on Admin.'
  );
  expect(named('Save')).toHaveLength(0);
  await press('Turn on Admin: bob-laptop');
  await press('Save');
  expect(server.has('nBOBCNTRL')).toEqual({ proxy: false, admin: true });
});

test('a save whose answer lacks the version is no success, and nothing is saved over it', async () => {
  const server = serve(data);
  await mount();
  await press('Proxy for alice-work-laptop');
  server.spoilNextAnswer((answer) => {
    delete answer.version;
    // The other person takes it back, and then the lists cannot be read.
    server.change((lists) => {
      lists.devices.find((d) => d.id === 'nWORKCNTRL')!.proxy = false;
    });
    spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch') as never);
  });
  const text = () => document.body.textContent!;
  // Notices of the tests before may still be there.
  const successes = () => text().split('Access saved').length;
  const before = successes();
  await press('Save');
  expect(text()).toContain('did not say what changed');
  expect(text()).toContain('Could not load the device list: Failed to fetch');
  expect(successes()).toBe(before);
  await press('Proxy for bob-laptop');
  expect(named('Save')[0].getAttribute('aria-disabled')).toBe('true');
  expect(text()).toContain('nothing more can be saved until the lists were read');
  await press('Save');
  expect(server.sent).toHaveLength(1);
  // A whole read shows how it is, and only what is asked for now is saved.
  await refresh();
  expect(isOn('Proxy for alice-work-laptop')).toBe(false);
  await press('Save');
  expect(server.sent).toHaveLength(2);
  expect(server.sent[1].version).toBeDefined();
  expect(server.has('nBOBCNTRL').proxy).toBe(false);
  expect(server.has('nWORKCNTRL').proxy).toBe(false);
});

test('a save whose answer lacks grants takes nothing from anybody', async () => {
  const server = serve(data);
  await mount();
  await press('Proxy for alice-work-laptop');
  server.spoilNextAnswer((answer) => {
    answer.devices = [];
    spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch') as never);
  });
  await press('Save');
  // The page still has everybody, and saves over nothing it did not read.
  expect(isOn('Proxy for bob-laptop')).toBe(true);
  await press('Proxy for ci-runner');
  await press('Save');
  expect(server.sent).toHaveLength(1);
  await refresh();
  await press('Save');
  expect(server.has('nBOBCNTRL').proxy).toBe(true);
  expect(server.has('nCICNTRL').proxy).toBe(false);
});

test('two questions about one device have buttons of different names', async () => {
  const server = serve(data);
  await mount();
  await press('Proxy for alice-work-laptop');
  await press('Admin for alice-work-laptop');
  server.loseNext();
  await press('Save');
  await press('Leave it off: Admin for alice-work-laptop');
  expect(named('Leave it off: Admin for alice-work-laptop')).toHaveLength(0);
  expect(named('Leave it off: Proxy for alice-work-laptop')).toHaveLength(1);
  expect(named('Turn on Proxy: alice-work-laptop')).toHaveLength(1);
});

test('an email in the search is not read out', async () => {
  serve(data);
  const { container } = await mount();
  const search = container.querySelector<HTMLInputElement>('input[aria-label="Search devices"]')!;
  await act(async () => {
    const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    set!.call(search, 'nobody@example.com');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(container.textContent).toContain('No device matches');
  expect(container.textContent).not.toContain('nobody@example.com');
});
