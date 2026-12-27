/**
 * The real Accounts page in a DOM (happy-dom), over a server in memory: its hooks, its questions and
 * its toasts are the app's own, and only the two API clients answer from here. The chart is left
 * out, because Recharts measures the window. A file calls `setup` before its tests and `dispose` after.
 */
import { mock, spyOn } from 'bun:test';
import { join } from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const src = (path: string) => join(import.meta.dir, '../../src', path);
mock.module(src('features/taproot-quota/live/components/QuotaBody.module.scss'), () => ({
  default: new Proxy({}, { get: (_, key) => String(key) }),
}));
// It animates only what a real browser lays out; here each animation has ended at once.
mock.module('motion/mini', () => ({
  animate: (_: unknown, __: unknown, options?: { onComplete?: () => void }) => {
    options?.onComplete?.();
    return { stop: () => {} };
  },
}));
// The static Accounts tests replace these for the whole run; here they are the real ones.
const realFiles = await import('../../src/features/authFiles/hooks/useAuthFilesData.ts?real');
const realQuota = await import('../../src/features/taproot-quota/useQuotaData.ts?real');
function applyRealHooks() {
  mock.module(src('features/authFiles/hooks/useAuthFilesData.ts'), () => realFiles);
  mock.module(src('features/taproot-quota/useQuotaData.ts'), () => realQuota);
  mock.module(src('features/taproot-quota/components/PoolChart.tsx'), () => ({
    PoolChart: () => null,
  }));
}
applyRealHooks();

const { act, createElement, Fragment } = await import('react');
const { createRoot } = await import('react-dom/client');
const { createMemoryRouter, RouterProvider } = await import('react-router-dom');
const { default: i18n } = await import('../../src/i18n');
const { useAuthStore, useNotificationStore } = await import('../../src/stores');
const { usePrivacyStore } = await import('../../src/stores/usePrivacyStore');
const { apiClient } = await import('../../src/services/api/client');
const { taprootApi } = await import('../../src/services/api/taproot');
const { AppNotices } = await import('../../src/components/layout/AppNotices');
const { AccountsPage } = await import('../../src/features/accounts/AccountsPage');
const { clearToasts } = await import('pergola');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

export { act };

/** A credential as the server lists it. */
export interface ServerFile {
  name: string;
  type: string;
  auth_index: string;
  email?: string;
  disabled?: boolean;
  priority?: number;
  modtime?: string;
  [key: string]: unknown;
}
export interface Sent {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: unknown;
}
type Answer = unknown | Promise<unknown>;

/** The server: the credentials it lists, the content it hands out, and what each write answers. */
export const server = {
  files: [] as ServerFile[],
  /** The accounts that taproot knows; it learns of a changed file later than the list does. */
  quota: [] as object[],
  /** Their quota windows. */
  windows: [] as object[],
  /** What a download of a name gives. */
  content: {} as Record<string, unknown>,
  sent: [] as Sent[],
  /** Answers a request ahead of the defaults; `undefined` leaves it to them. */
  on: null as ((sent: Sent) => Answer) | null,
  writes: () => server.sent.filter(({ method }) => method !== 'GET'),
};

const body = (config: unknown) => (config as { data?: unknown } | undefined)?.data;
const defaults = (sent: Sent): Answer => {
  if (sent.method === 'GET') {
    if (sent.path === '/credentials')
      return { observed_at: '2026-11-10T12:00:00Z', files: server.files };
    if (sent.path === '/credentials/models') return { models: [] };
    if (sent.path.startsWith('/routing/model-definitions/')) return { models: [] };
    return {};
  }
  if (sent.path === '/credentials' && sent.method === 'DELETE') {
    const names = (sent.body as { names?: string[] } | undefined)?.names ?? [];
    server.files = names.length ? server.files.filter((f) => !names.includes(f.name)) : [];
    return names.length > 1
      ? { status: 'ok', deleted: names.length, files: names }
      : { status: 'ok' };
  }
  if (sent.path === '/credentials/status') {
    const { name, disabled } = sent.body as { name: string; disabled: boolean };
    server.files = server.files.map((f) => (f.name === name ? { ...f, disabled } : f));
    return { status: 'ok', disabled };
  }
  return { status: 'ok' };
};
const answer = async (method: Sent['method'], url: string, data: unknown): Promise<unknown> => {
  const sent: Sent = { method, path: url.split('?')[0], body: data };
  server.sent.push(sent);
  const own = server.on?.(sent);
  return own === undefined ? defaults(sent) : own;
};

// Both the client and its class: another file may have left a method on the client itself.
const stubClient = (client: typeof apiClient) => [
  spyOn(client, 'get').mockImplementation((url) => answer('GET', url, undefined) as never),
  spyOn(client, 'post').mockImplementation((url, data) => answer('POST', url, data) as never),
  spyOn(client, 'put').mockImplementation((url, data) => answer('PUT', url, data) as never),
  spyOn(client, 'patch').mockImplementation((url, data) => answer('PATCH', url, data) as never),
  spyOn(client, 'delete').mockImplementation(
    (url, config) => answer('DELETE', url, body(config)) as never
  ),
  spyOn(client, 'postForm').mockImplementation(
    (url, form) => answer('POST', url, (form as FormData).getAll('file')) as never
  ),
  spyOn(client, 'getRaw').mockImplementation(async (url) => {
    const name = new URL(url, 'http://localhost').searchParams.get('name') ?? '';
    const own = await answer('GET', '/credentials/download', name);
    const content = own && Object.keys(own as object).length ? own : (server.content[name] ?? {});
    return { data: new Blob([JSON.stringify(content)]) } as never;
  }),
];
const stubAll = () => [
  ...stubClient(apiClient),
  ...stubClient(Object.getPrototypeOf(apiClient) as typeof apiClient),
  spyOn(taprootApi, 'accounts').mockImplementation(
    async () => ({ accounts: server.quota }) as never
  ),
  spyOn(taprootApi, 'quotaCurrent').mockImplementation(
    async () => ({ accounts: server.windows }) as never
  ),
  spyOn(taprootApi, 'quotaSeries').mockImplementation(async () => ({ series: [] }) as never),
];

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;

/** Lets every answer that is ready arrive and be drawn. */
export const settle = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Opens Accounts, with System before it in the history. */
export async function openAccounts(files: ServerFile[], path = '/accounts', quota = false) {
  await i18n.changeLanguage('en');
  Object.assign(server, { files, content: {}, sent: [], on: null });
  if (!quota) Object.assign(server, { quota: [], windows: [] });
  useAuthStore.setState({ connectionStatus: 'connected' });
  usePrivacyStore.setState({ showEmails: false });
  const page = createElement(AccountsPage);
  const router = createMemoryRouter(
    [
      { path: '/accounts', element: page },
      { path: '*', element: createElement('h1', null, 'Another page') },
    ],
    { initialEntries: ['/system', path], initialIndex: 1 }
  );
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      createElement(
        Fragment,
        null,
        createElement(RouterProvider, { router }),
        createElement(AppNotices)
      )
    )
  );
  await settle();
  return router;
}

export async function close() {
  await act(async () => root?.unmount());
  host?.remove();
  root = host = null;
  act(() => {
    clearToasts();
    useNotificationStore.setState({
      confirmation: { id: 0, isOpen: false, answered: false, options: null },
    });
  });
}
let spies: ReturnType<typeof stubAll> = [];
/** Another file that used this has put everything back, so each one sets it up again. */
export function setup() {
  if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  applyRealHooks();
  spies = stubAll();
}
export function dispose() {
  for (const spy of spies) spy.mockRestore();
  // A restored spy leaves the class's method on the client, where a later file's stub of the class is missed.
  const own = apiClient as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(own)) {
    if (typeof own[name] === 'function' && own[name] === Object.getPrototypeOf(apiClient)[name])
      delete own[name];
  }
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
}

/** A control by its role's elements and its name, in the dialog on top when there is one. */
const shownName = (el: Element) =>
  (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
export const top = (): ParentNode =>
  [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].at(-1) ?? document;
export function find(
  selector: string,
  name: string | RegExp,
  scope: ParentNode = top()
): HTMLElement {
  const all = [...scope.querySelectorAll<HTMLElement>(selector)];
  const found = all.find((el) =>
    typeof name === 'string' ? shownName(el) === name : name.test(shownName(el))
  );
  if (!found) throw new Error(`No ${selector} "${name}" among ${all.map(shownName).join(' | ')}`);
  return found;
}
export const button = (name: string | RegExp, scope?: ParentNode) => find('button', name, scope);
export async function press(el: HTMLElement) {
  await act(async () => el.click());
  await settle();
}
/** The field that a label names. */
export function field(label: string | RegExp): HTMLInputElement | HTMLTextAreaElement {
  const id = find('label', label).getAttribute('for')!;
  return document.getElementById(id) as HTMLInputElement;
}
export async function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const own = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(own.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
export const key = (name: string, target: EventTarget = document.activeElement ?? document.body) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
    );
  });
export const toasts = () =>
  [...document.querySelectorAll('.pg-toast')].map((el) => el.textContent ?? '').join(' | ');
/** Refresh All, as the shell's button does it. */
export async function refresh() {
  const { triggerHeaderRefresh } = await import('../../src/hooks/useHeaderRefresh');
  await act(async () => void (await triggerHeaderRefresh()));
  await settle();
}
