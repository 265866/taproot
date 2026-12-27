/** Renders the loaded Access page as static markup. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { createTaprootClient } from '@/services/api/taproot';
import type { AccessViewProps } from '@/features/taproot-access/TaprootAccessPage';
import { data, NOW, onDesktop } from './fixtures/accessDevices';

const { AccessView } = await import('@/features/taproot-access/TaprootAccessPage');
const { draftFrom } = await import('@/features/taproot-access/model/accessModel');
const { accessEdits } = await import('./helpers/accessEdits');

const render = (over: Partial<AccessViewProps> = {}) =>
  renderToStaticMarkup(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(AccessView, {
        data,
        me: onDesktop,
        draft: draftFrom(data),
        setDraft: () => {},
        query: '',
        now: NOW,
        saving: false,
        saveError: '',
        onSave: () => {},
        onReset: () => {},
        onAllow: async () => null,
        onDeny: async () => {},
        ...over,
      })
    )
  );

/** Each table row's cells, as their text. */
const rows = (html: string) =>
  [...html.matchAll(/<tr[^>]*class="pg-table-row"[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => cell[1])
  );

/** The opening tag of a switch, by its name. */
const switchTag = (html: string, name: string) =>
  [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)]
    .map((match) => match[0])
    .find((tag) => tag.includes(`aria-label="${name}"`)) ?? '';

describe('the device table', () => {
  test('every row has the four columns of the header, with a switch under each permission', () => {
    const html = render({ initiallyUnfolded: true });
    const all = rows(html);
    expect(all.length).toBeGreaterThan(10);
    for (const cells of all) {
      expect(cells).toHaveLength(4);
      // A device that left has no switches, only Forget beside its name.
      const gone = />(Forget|Keep)</.test(cells[0]);
      for (const cell of cells.slice(2)) expect(cell.includes('role="switch"')).toBe(!gone);
    }
  });

  test('sections in order, with the fold closed and its count shown', () => {
    const html = render();
    const order = [
      'Requests',
      '>Yours<',
      '>Servers<',
      '>Alice<',
      '>bob@github<',
      'other devices can reach',
      '>Removed<',
      'Addresses without Tailscale',
    ];
    let at = -1;
    for (const marker of order) {
      const next = html.indexOf(marker, at + 1);
      expect(next).toBeGreaterThan(at);
      at = next;
    }
    expect(html).toContain('6 other devices can reach this server and have no access');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('bob-phone');
    // The owner's login is an email, hidden until Show emails is on.
    expect(html).toContain('a•••e@e•••.org');
    expect(html).toContain('other tailnet');
  });

  test('the open fold lists the hidden devices, and their Admin switches work', () => {
    const html = render({ initiallyUnfolded: true });
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('dana&#x27;s device · 100.64.0.31');
    expect(html).toContain('dana&#x27;s device · fd7a:115c:a1e0::32');
    expect(html).toContain('dana&#x27;s device ·0003');
    expect(html).toContain('bob-phone');
    expect(html).not.toContain('from a request');
    const danaAdmin = switchTag(html, 'Admin for dana&#x27;s device · 100.64.0.31');
    expect(danaAdmin).not.toBe('');
    expect(danaAdmin).not.toContain('disabled');
    expect(switchTag(html, 'Admin for taproot-host')).toContain('aria-disabled="true"');
  });

  test('rows show no presence and keep OS and MagicDNS in the tooltip', () => {
    const html = render({ initiallyUnfolded: true });
    expect(html).toContain('title="Linux · alice-desktop.tailnet-0000.ts.net"');
    expect(html).toContain(
      'title="alice-mbp.tailnet-1111.ts.net · Linux · alice-mbp.tailnet-1111.ts.net"'
    );
    expect(html).toContain('>Work laptop<');
    expect(html).not.toContain('Online');
    expect(html).not.toContain('Last seen');
    expect(html).not.toContain('days ago');
    expect(html).not.toContain('Joined');
  });

  const text = (html: string) => html.replace(/<[^>]+>/g, '');
  /** The facts of the first request. */
  const facts = (html: string) => {
    const [line] = /<div class="pg-row-detail">[\s\S]*?<\/div>/.exec(html) ?? [''];
    return [...line.matchAll(/<span>([^<]+)<\/span>/g)].map((match) => match[1]);
  };

  test('requests show who, which client, when, and how often, with Allow and Deny', () => {
    const html = render();
    expect(html).toContain('Dana&#x27;s PC');
    expect(facts(html).slice(0, 4)).toEqual([
      'd•••a@e•••.com',
      'Claude Code',
      '14 minutes ago',
      '7 times',
    ]);
    expect(html).toContain('aria-label="Allow Dana&#x27;s PC"');
    expect(html).toContain('aria-label="Deny Dana&#x27;s PC"');
  });

  test('a request from a nameless device shows its IP, else its ID', () => {
    const nameless = { ...data, requests: [{ ...data.requests[0], name: '' }] };
    const html = render({ data: nameless, draft: draftFrom(nameless) });
    expect(html).toContain('aria-label="Allow dana&#x27;s device · 100.64.0.31"');
    // The tailnet read did not list the device, so there is no IP to show.
    const unlisted = {
      ...nameless,
      devices: nameless.devices.map((d) =>
        d.id === nameless.requests[0].nodeId ? { ...d, addresses: [] } : d
      ),
    };
    expect(render({ data: unlisted, draft: draftFrom(unlisted) })).toContain(
      'aria-label="Allow dana&#x27;s device ·0001"'
    );
  });

  test("a request shows the device's address and ID, and marks a name the device chose", () => {
    const html = render();
    // Dana's device is a sharee's, which Tailscale does not name.
    expect(text(html)).toContain('named by the device');
    expect(facts(html).slice(4)).toEqual(['100.64.0.31', 'ID nDANA0001CNTRL']);
    const bob = {
      ...data,
      requests: [{ ...data.requests[0], nodeId: 'nBOBCNTRL', name: 'laptop', outside: false }],
    };
    const bobFacts = facts(render({ data: bob, draft: draftFrom(bob) }));
    expect(bobFacts).toContain('Tailscale name bob-laptop');
    expect(bobFacts).toContain('ID nBOBCNTRL');
    // A request named by its Tailscale name is not marked.
    const plain = { ...bob, requests: [{ ...bob.requests[0], name: 'bob-laptop' }] };
    const plainHtml = text(render({ data: plain, draft: draftFrom(plain) }));
    expect(plainHtml).not.toContain('named by the device');
    expect(plainHtml).not.toContain('Tailscale name');
  });

  test('a locked switch says so beside it, and the page says why in full', () => {
    const html = render();
    for (const [label, note, reason] of [
      ['Proxy for taproot-host', 'always', 'Taproot&#x27;s own server always has Proxy.'],
      ['Admin for taproot-host', 'never', 'Taproot&#x27;s own server never gets Admin.'],
      ['Admin for alice-desktop', 'needed by you', 'This is the device you are using.'],
      [
        'Admin for 192.0.2.20/32',
        'never',
        'Addresses without Tailscale can use the proxy but never get Admin.',
      ],
    ]) {
      const tag = switchTag(html, label);
      expect(tag).toContain('aria-disabled="true"');
      const text = (/aria-describedby="([^"]+)"/.exec(tag)?.[1] ?? '')
        .split(' ')
        .map((id) => new RegExp(`id="${id}">(?:<span[^>]*>)?([^<]*)<`).exec(html)?.[1])
        .join(' | ');
      expect(text).toContain(reason);
      expect(text).toEndWith(` | ${note}`);
    }
    const free = switchTag(html, 'Proxy for bob-laptop');
    expect(free).not.toContain('aria-describedby');
    expect(free).not.toContain('disabled');
  });

  test('a request for the dashboard says so, and one for Proxy does not', () => {
    expect(render()).toContain('>wants dashboard<');
    const proxyOnly = { ...data, requests: [{ ...data.requests[0], asked: 'proxy' as const }] };
    expect(render({ data: proxyOnly })).not.toContain('wants dashboard');
  });

  test('a request from a labeled device shows the label, and Allow starts from it', () => {
    const labeled = {
      ...data,
      devices: data.devices.map((d) => (d.id === 'nBOBCNTRL' ? { ...d, label: 'Bob laptop' } : d)),
      requests: [{ ...data.requests[0], nodeId: 'nBOBCNTRL', name: 'Windows PC', outside: false }],
    };
    const html = render({ data: labeled, draft: draftFrom(labeled) });
    expect(html).toContain('aria-label="Allow Bob laptop"');
    expect(html).not.toContain('Windows PC');
  });

  test('devices with a permission have a rename button, and a staged name shows in its row', () => {
    const html = render();
    expect(html).toContain('aria-label="Rename alice-desktop"');
    expect(html).toContain('aria-label="Rename Work laptop"');
    expect(html).not.toContain('aria-label="Rename taproot-host"');
    // alice-work-laptop has no permission, so a name for it would not be saved.
    expect(html).toContain('aria-label="Proxy for alice-work-laptop"');
    expect(html).not.toContain('aria-label="Rename alice-work-laptop"');
    const edits = accessEdits(data);
    edits.rename('nBOBCNTRL', 'Bob laptop');
    const renamed = render({ draft: edits.draft });
    expect(renamed).toContain('aria-label="Rename Bob laptop"');
    expect(renamed).toContain('aria-label="Proxy for Bob laptop"');
    expect(renamed).toContain('1 unsaved change');
    // Switching the permissions off drops the staged name from the row and the change count.
    edits.set('nBOBCNTRL', { proxy: false, admin: false });
    const off = render({ draft: edits.draft });
    expect(off).toContain('aria-label="Proxy for bob-laptop"');
    expect(off).not.toContain('Bob laptop');
    expect(off).not.toContain('aria-label="Rename bob-laptop"');
    expect(off).toContain('1 unsaved change');
    // Switching one on makes the row renamable before the save.
    edits.set('nWORKCNTRL', { proxy: true, admin: false });
    expect(render({ draft: edits.draft })).toContain('aria-label="Rename alice-work-laptop"');
  });

  test('no explanations, and no save bar until something changes', () => {
    const html = render();
    expect(html).not.toContain('New devices start with nothing');
    expect(html).not.toContain('sends model requests through taproot');
    expect(html).not.toContain('unsaved');
    const edits = accessEdits(data);
    edits.set('nBOBCNTRL', { proxy: false, admin: false });
    expect(render({ draft: edits.draft })).toContain('1 unsaved change');
  });
});

describe('request calls', () => {
  let server: ReturnType<typeof Bun.serve>;
  const seen: { method: string; path: string; header: string | null; body: string }[] = [];
  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      async fetch(request) {
        seen.push({
          method: request.method,
          path: new URL(request.url).pathname,
          header: request.headers.get('x-taproot-request'),
          body: await request.text(),
        });
        return Response.json({ ok: true });
      },
    });
  });
  afterAll(() => server.stop(true));

  test('Deny dismisses the request, Allow closes it, and the gate posts its name, all with the request header', async () => {
    const client = createTaprootClient(`http://127.0.0.1:${server.port}/taproot/api/v1`);
    await client.dismissRequest('nDANA0001CNTRL');
    await client.allowRequest('nDANA0001CNTRL');
    await client.requestAccess("Dana's PC");
    expect(seen).toEqual([
      {
        method: 'POST',
        path: '/taproot/api/v1/access/requests/nDANA0001CNTRL/dismiss',
        header: '1',
        body: '',
      },
      {
        method: 'POST',
        path: '/taproot/api/v1/access/requests/nDANA0001CNTRL/allow',
        header: '1',
        body: '',
      },
      {
        method: 'POST',
        path: '/taproot/api/v1/access/request',
        header: '1',
        body: JSON.stringify({ name: "Dana's PC" }),
      },
    ]);
  });
});

describe('a link to one request', () => {
  test("marks that device's request as the focus target, and no other", () => {
    const tagOf = (html: string) =>
      [...html.matchAll(/<[^>]*data-focused="true"[^>]*>/g)].map((m) => m[0]);
    const focused = tagOf(render({ focusNodeId: 'nDANA0001CNTRL' }));
    expect(focused).toHaveLength(1);
    expect(focused[0]).toContain('tabindex="-1"');
    expect(tagOf(render())).toEqual([]);
    expect(tagOf(render({ focusNodeId: 'nNOSUCHNODE' }))).toEqual([]);
  });
});
