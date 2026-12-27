/** Drives the Routing page's cards and its weight dialog in a DOM (happy-dom). */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { buildRoutingBoard } = await import('@/services/api/routing');
const { MemberCard } = await import('@/features/routing/components/MemberCard');
const { WeightDialog } = await import('@/features/routing/components/WeightDialog');
const { withApp } = await import('./helpers/withApp');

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

const { members } = buildRoutingBoard({}, [
  { name: 'main.json', type: 'codex', email: 'main@example.com', priority: 0 },
  { name: 'runtime', type: 'gemini', runtimeOnly: true },
]);
const memberOf = (name: string) => members.find((member) => member.credentialName === name)!;
const card = (name: string, onStep = (..._: unknown[]) => {}) =>
  createElement(MemberCard, {
    member: memberOf(name),
    route: { key: '', state: 'ineligible', share: null },
    strategy: 'round-robin',
    weights: [],
    cooldownSeconds: 0,
    theme: 'dark',
    canMoveUp: false,
    canMoveDown: true,
    dragging: false,
    onDragStart: () => {},
    onDragEnd: () => {},
    onStep,
    onEditWeights: () => {},
  });
const openMenu = async (container: HTMLElement) => {
  await act(async () => container.querySelector<HTMLElement>('[aria-haspopup="menu"]')!.click());
  return document.querySelector<HTMLElement>('[role="menu"]')!;
};

describe('a member card', () => {
  test("has its tooltip's facts in the menu, for a keyboard or a finger", async () => {
    const menu = await openMenu(await mount(card('main.json')));
    expect(menu.textContent).toContain('Does not offer this model');
  });

  test('says in the menu why a move is blocked, and does not make it', async () => {
    const steps: unknown[][] = [];
    const container = await mount(card('main.json', (...step) => steps.push(step)));
    const menu = await openMenu(container);
    const [up, down] = menu.querySelectorAll<HTMLElement>('[role="menuitem"]');
    expect(up.textContent).toContain('Already alone in the first tier');
    await act(async () => up.click());
    expect(steps).toEqual([]);
    await act(async () => down.click());
    expect(steps).toEqual([[memberOf('main.json').key, 'down']]);
  });

  test('of a runtime credential blocks both moves', async () => {
    const menu = await openMenu(await mount(card('runtime')));
    for (const item of menu.querySelectorAll('[role="menuitem"]')) {
      expect(item.getAttribute('aria-disabled')).toBe('true');
    }
    expect(menu.textContent).toContain('no file to store a priority');
  });
});

test('Enter in the weight dialog applies, and does not press the button that gets focus next', async () => {
  const applied: unknown[] = [];
  await mount(
    createElement(WeightDialog, {
      open: true,
      member: memberOf('main.json'),
      weights: [5],
      strategy: 'weighted-round-robin',
      onApply: (key, weights) => applied.push([key, weights]),
      onClose: () => {},
    })
  );
  const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  await act(async () => field.dispatchEvent(enter));
  expect(applied).toEqual([[memberOf('main.json').key, [5]]]);
  expect(enter.defaultPrevented).toBe(true);
});
