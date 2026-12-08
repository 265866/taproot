import { en } from '@/i18n/resources';

import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { apiClient } from '../src/services/api/client';
import {
  anthropicResetGrantBlocker,
  claimClaudeResetGrant,
  parseAnthropicResetGrantStatus,
  readClaudeOrganization,
  readClaudeResetGrants,
  AnthropicResetGrantUnknownOutcome,
  AnthropicResetGrantError,
  ANTHROPIC_RESET_RESULTS,
  ANTHROPIC_RESET_REQUEST_ID_RE,
  type AnthropicResetClaimAnswer,
} from '../src/services/api/claudeResetGrants';
import { apiCallApi, type ApiCallRequest } from '../src/services/api/apiCall';
import { createTaprootClient, taprootApi } from '../src/services/api/taproot';
import type { AuthFileCooldownResetResponse } from '../src/services/api/authFiles';
import {
  createResetGrantOperations,
  ResetGrantPreflightError,
  resetGrantFailureMessageKey,
  RETRY_WINDOW_MS,
} from '../src/features/taproot-quota/live/providers/claude/resetGrantOperations';

const organization = '11111111-2222-3333-4444-555555555555';
const grant = { id: 'test-grant', resets_total: 2, resets_left: 2, usable_now: true };
const block = { eligible: true, at_limit: true, grants: [grant] };
const status = () => parseAnthropicResetGrantStatus(block)!;
const originalRequest = apiCallApi.request;
const originalClaim = taprootApi.claimReset;
afterEach(() => {
  apiCallApi.request = originalRequest;
  taprootApi.claimReset = originalClaim;
});

/** A taproot client whose server answers every request with `status` and `body`. */
function serverAnswering(status: number, body: unknown) {
  return createTaprootClient('/taproot/api/v1', async () =>
    typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status })
  );
}

describe('Claude reset grant fail-closed parsing', () => {
  test('valid block and refusing defaults', () => {
    expect(status().grants[0].useRequiresLimit).toBe(true);
    expect(anthropicResetGrantBlocker(status(), grant.id)).toBeNull();
    expect(anthropicResetGrantBlocker({ ...status(), atLimit: false }, grant.id)).toBe(
      'not_limited'
    );
    expect(anthropicResetGrantBlocker({ ...status(), eligible: false }, grant.id)).toBe(
      'ineligible'
    );
    const missing = parseAnthropicResetGrantStatus({
      ...block,
      grants: [{ ...grant, usable_now: undefined }],
    })!;
    expect(anthropicResetGrantBlocker(missing, grant.id)).toBe('not_usable');
  });
  test('rejects malformed blocks and grants', () => {
    for (const value of [
      undefined,
      {},
      { ...block, eligible: 1 },
      { ...block, grants: {} },
      { ...block, grants: [grant, grant] },
      { ...block, cooldown_until: 'bad' },
    ]) {
      expect(parseAnthropicResetGrantStatus(value)).toBeNull();
    }
    for (const fields of [
      { id: '../bad' },
      { resets_left: -1 },
      { resets_left: 3 },
      { resets_total: 1.5 },
      { paused: 'false' },
      { starts_at: 'bad' },
      { clears: {} },
    ]) {
      expect(
        parseAnthropicResetGrantStatus({ ...block, grants: [{ ...grant, ...fields }] })
      ).toBeNull();
    }
  });
});

test('reads go through the proxy, and the claim goes to taproot without a token', async () => {
  const calls: ApiCallRequest[] = [];
  apiCallApi.request = async (request) => {
    calls.push(request);
    const body = request.url.endsWith('profile')
      ? { organization: { uuid: organization } }
      : { cedar_ember: block };
    return { statusCode: 200, body, bodyText: '', header: {} };
  };
  const sent: { path: string; method: string; body: unknown; header: string | null }[] = [];
  const client = createTaprootClient('/taproot/api/v1', async (input, init) => {
    sent.push({
      path: String(input),
      method: init?.method ?? 'GET',
      body: JSON.parse(String(init?.body)),
      header: new Headers(init?.headers).get('Authorization'),
    });
    return Response.json({ code: 'reset', reason: null });
  });
  await readClaudeResetGrants('index');
  expect(await readClaudeOrganization('index')).toBe(organization);
  expect(await claimClaudeResetGrant('index', grant.id, 'request-1', client)).toEqual({
    code: 'reset',
    reason: null,
  });
  expect(calls.map((call) => call.url)).toEqual([
    'https://api.anthropic.com/api/oauth/usage?cedar_ember=1&skip_spend=1',
    'https://api.anthropic.com/api/oauth/profile',
  ]);
  expect(sent).toEqual([
    {
      path: '/taproot/api/v1/resets/claim',
      method: 'POST',
      body: { authIndex: 'index', grantId: grant.id, requestId: 'request-1' },
      header: null,
    },
  ]);
  for (const call of calls) {
    expect(call.authIndex).toBe('index');
    expect(call.header?.Authorization).toBe('Bearer $TOKEN$');
    expect(call.header?.['anthropic-beta']).toBe('oauth-2025-04-20');
    expect(call.header?.['User-Agent']).toBe('claude-cli/2.1.280 (external, cli)');
  }
});

test('claim answers: a 200 with a known code settles, an answer that says it was never sent spent nothing, the rest are unknown', async () => {
  const claim = (status: number, body: unknown) =>
    claimClaudeResetGrant('a', grant.id, 'r', serverAnswering(status, body));
  for (const code of ANTHROPIC_RESET_RESULTS) {
    expect(await claim(200, { code, reason: null })).toEqual({ code, reason: null });
  }
  expect(await claim(200, { code: 'unavailable', reason: 'not_next_grant' })).toEqual({
    code: 'unavailable',
    reason: 'not_next_grant',
  });
  expect(await claim(200, { code: 'unavailable', reason: 'made_up' })).toEqual({
    code: 'unavailable',
    reason: null,
  });
  expect(
    await claim(409, { error: { code: 'claim_in_flight', message: 'a claim is running' } })
  ).toEqual({ code: 'unavailable', reason: 'claim_in_flight' });
  for (const [status, code] of [
    [502, 'upstream_failed'],
    [503, 'not_ready'],
    [404, 'not_found'],
    [400, 'invalid_body'],
  ] as const) {
    expect(await claim(status, { error: { code, message: code } })).toEqual({
      code: 'unavailable',
      reason: 'not_sent',
    });
  }
  for (const [status, body] of [
    [502, { error: { code: 'unknown_outcome', message: 'no answer from Anthropic' } }],
    [409, { error: { code: 'conflict', message: 'other' } }],
    [502, { error: { code: 'bad_gateway', message: 'other' } }],
    [503, { error: { code: 'unavailable', message: 'other' } }],
    [404, { error: { code: 'other', message: 'other' } }],
    [500, { code: 'reset' }],
    [200, { code: 'unexpected' }],
    [200, { result: 'reset' }],
    [200, { code: 'reset', reason: 'reset_unconfirmed' }],
    [200, { code: 'unavailable', reason: 'stamp_indeterminate' }],
    [200, 'not json'],
    [502, '<html>Bad gateway</html>'],
  ] as const) {
    await expect(claim(status, body)).rejects.toBeInstanceOf(AnthropicResetGrantUnknownOutcome);
  }
  const offline = createTaprootClient('/taproot/api/v1', async () => {
    throw new TypeError('Failed to fetch');
  });
  await expect(claimClaudeResetGrant('a', grant.id, 'r', offline)).rejects.toThrow(
    'outcome is unknown'
  );
});

test('a claim with a malformed grant or request ID is never sent', async () => {
  let sent = 0;
  const client = createTaprootClient('/taproot/api/v1', async () => {
    sent++;
    return Response.json({ code: 'reset' });
  });
  for (const [authIndex, grantId, requestId] of [
    ['', grant.id, 'r'],
    ['a', '../bad', 'r'],
    ['a', grant.id, 'bad id'],
  ]) {
    await expect(
      claimClaudeResetGrant(authIndex, grantId, requestId, client)
    ).rejects.toMatchObject({ code: 'malformed' });
  }
  expect(sent).toBe(0);
});

async function withGlobalCrypto(source: unknown, run: () => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: source });
    await run();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    else Reflect.deleteProperty(globalThis, 'crypto');
  }
}

function mockDefaultResetRequests(result: 'reset' | 'unknown' = 'reset') {
  const calls: { method: string; url: string; data?: string }[] = [];
  const fullBlock = {
    ...block,
    ineligible_reason: null,
    next_grant_id: grant.id,
    weekly_resets_at: null,
    cooldown_until: null,
    grants: [
      {
        ...grant,
        label: 'Test grant',
        resets_total: 1,
        resets_left: 1,
        starts_at: '2000-01-01T00:00:00Z',
        ends_at: '2099-01-01T00:00:00Z',
        clears: ['five_hour', 'seven_day', 'seven_day_overage_included'],
        paused: false,
        use_requires_limit: false,
        percent_used: { five_hour: 0, seven_day: 100, seven_day_overage_included: 0 },
        blocking: [],
        arm: null,
      },
    ],
  };
  apiCallApi.request = async (request) => {
    calls.push(request);
    const body = request.url.endsWith('/profile')
      ? {
          account: { uuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
          organization: { uuid: organization },
        }
      : { cedar_ember: fullBlock };
    return { statusCode: 200, body, bodyText: '', header: {} };
  };
  taprootApi.claimReset = async (body) => {
    calls.push({ method: 'POST', url: '/resets/claim', data: JSON.stringify(body) });
    return { code: result, reason: null };
  };
  return calls;
}

describe('Claude reset grant default request ID integration', () => {
  test('HTTP crypto without randomUUID still dispatches a valid reset claim', async () => {
    using cooldown = spyOn(apiClient, 'post').mockResolvedValue({
      status: 'ok',
      auth_index: 'index',
    });
    const calls = mockDefaultResetRequests();
    let randomCalls = 0;
    await withGlobalCrypto(
      {
        getRandomValues(bytes: Uint8Array) {
          randomCalls++;
          bytes.fill(10);
          return bytes;
        },
      },
      async () => {
        const operations = createResetGrantOperations();
        expect(await operations.run('account', 'index', grant.id)).toEqual({
          code: 'reset',
          reason: null,
          unresolved: false,
        });
        expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'POST']);
        expect(calls[0].url).toEndWith('/api/oauth/profile');
        expect(calls[1].url).toEndWith('/api/oauth/usage?cedar_ember=1&skip_spend=1');
        expect(calls[2].url).toBe('/resets/claim');
        const payload = JSON.parse(calls[2].data!);
        expect(payload).toEqual({
          authIndex: 'index',
          grantId: grant.id,
          requestId: '0a'.repeat(16),
        });
        expect(payload.requestId).toMatch(/^[0-9a-f]{32}$/);
        expect(payload.requestId).toMatch(ANTHROPIC_RESET_REQUEST_ID_RE);
        expect(operations.inspect('account')).toMatchObject({
          requestId: payload.requestId,
          code: 'reset',
        });
        expect(randomCalls).toBe(1);
        expect(cooldown).toHaveBeenCalledWith('/routing/cooldown/reset', { auth_index: 'index' });
      }
    );
  });

  test('HTTP fallback reuses one secure request ID after an unknown claim outcome', async () => {
    const calls = mockDefaultResetRequests('unknown');
    let randomCalls = 0;
    await withGlobalCrypto(
      {
        getRandomValues(bytes: Uint8Array) {
          randomCalls++;
          bytes.fill(randomCalls);
          return bytes;
        },
      },
      async () => {
        const operations = createResetGrantOperations();
        await expect(operations.run('account', 'index', grant.id)).rejects.toBeInstanceOf(
          AnthropicResetGrantUnknownOutcome
        );
        const originalId = operations.inspect('account')?.requestId;
        expect(originalId).toMatch(/^[0-9a-f]{32}$/);
        await expect(operations.run('account', 'index', grant.id)).rejects.toBeInstanceOf(
          AnthropicResetGrantUnknownOutcome
        );
        const posts = calls.filter((call) => call.method === 'POST');
        expect(posts).toHaveLength(2);
        expect(posts.map((call) => JSON.parse(call.data!).requestId)).toEqual([
          originalId,
          originalId,
        ]);
        expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'POST', 'GET', 'POST']);
        expect(operations.inspect('account')?.code).toBeUndefined();
        expect(randomCalls).toBe(1);
      }
    );
  });

  test('missing secure randomness prevents spending and journaling without leaving busy state', async () => {
    const calls = mockDefaultResetRequests();
    await withGlobalCrypto({}, async () => {
      const operations = createResetGrantOperations();
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = operations.run('account', 'index', grant.id);
        await expect(result).rejects.toBeInstanceOf(ResetGrantPreflightError);
        await expect(result).rejects.toMatchObject({
          stage: 'request_id',
          reason: 'generation_failed',
        });
        expect(operations.inspect('account')).toBeUndefined();
      }
      expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'GET', 'GET']);
    });
  });
});

function setup() {
  let revision = 1;
  let now = 100;
  let count = 0;
  const ids: string[] = [];
  const cleared: string[] = [];
  const deps = {
    revision: () => revision,
    now: () => now,
    requestId: () => `request-${++count}`,
    readStatus: async () => status(),
    readOrganization: async () => organization,
    resetCooldown: async (authIndex: string): Promise<AuthFileCooldownResetResponse> => {
      cleared.push(authIndex);
      return { status: 'ok', auth_index: authIndex, models: [] };
    },
    claim: async (
      _auth: string,
      _grant: string,
      id: string
    ): Promise<AnthropicResetClaimAnswer> => {
      ids.push(id);
      throw new AnthropicResetGrantUnknownOutcome();
    },
  };
  return {
    deps,
    ids,
    cleared,
    nextSession: () => {
      revision++;
    },
    advance: () => {
      now += RETRY_WINDOW_MS;
    },
  };
}

test('confirmed Claude resets clear only the redeemed credential cooldown before returning', async () => {
  for (const code of ['reset', 'already_used'] as const) {
    const h = setup();
    h.deps.claim = async (_auth, _grant, id) => {
      expect(h.cleared).toEqual([]);
      h.ids.push(id);
      return { code, reason: null };
    };
    const operations = createResetGrantOperations(h.deps);
    expect(await operations.run('account', 'credential-a', grant.id)).toEqual({
      code,
      reason: null,
      unresolved: false,
    });
    expect(h.cleared).toEqual(['credential-a']);
    expect(h.ids).toEqual(['request-1']);
    expect(operations.inspect('account')?.code).toBe(code);
  }
});

test('refused or unknown reset outcomes never clear routing cooldowns', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  expect(h.cleared).toEqual([]);
  for (const code of ANTHROPIC_RESET_RESULTS) {
    if (code === 'reset' || code === 'already_used') continue;
    h.deps.claim = async () => ({ code, reason: null });
    await operations.run('account', 'a', grant.id);
    expect(h.cleared).toEqual([]);
  }
});

test('cooldown clear failures keep the reset settled and report manual recovery', async () => {
  for (const failure of ['network', 'status', 'credential']) {
    const h = setup();
    h.deps.claim = async (_auth, _grant, id) => {
      h.ids.push(id);
      return { code: 'reset', reason: null };
    };
    h.deps.resetCooldown = async (authIndex) => {
      h.cleared.push(authIndex);
      if (failure === 'network') throw new Error('unavailable');
      return JSON.parse(
        JSON.stringify({
          status: failure === 'status' ? 'error' : 'ok',
          auth_index: failure === 'credential' ? 'other' : authIndex,
          models: [],
        })
      );
    };
    const operations = createResetGrantOperations(h.deps);
    expect(await operations.run('account', 'a', grant.id)).toEqual({
      code: 'cooldown_clear_failed',
      reason: null,
      unresolved: false,
    });
    expect(operations.inspect('account')?.code).toBe('reset');
    expect(h.ids).toEqual(['request-1']);
    expect(h.cleared).toEqual(['a']);
  }
});

test('connection changes after a claim prevent cooldown clearing on the replacement connection', async () => {
  const h = setup();
  h.deps.claim = async () => {
    h.nextSession();
    return { code: 'reset', reason: null };
  };
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('session');
  expect(h.cleared).toEqual([]);
  expect(operations.inspect('account')).toBeUndefined();
});

test('a connection change during cooldown clearing cannot report success for the new session', async () => {
  const h = setup();
  h.deps.claim = async () => ({ code: 'reset', reason: null });
  h.deps.resetCooldown = async (authIndex) => {
    h.nextSession();
    return { status: 'ok', auth_index: authIndex, models: [] };
  };
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('session');
  expect(operations.inspect('account')).toBeUndefined();
});

test('unknown outcome retains request ID across retries; expiry blocks', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  expect(h.ids).toEqual(['request-1', 'request-1']);
  await expect(operations.run('account', 'a', 'other-grant')).rejects.toThrow('expired');
  h.advance();
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('expired');
  expect(h.ids).toHaveLength(2);
});

test('fresh spend rechecks eligibility and blocks concurrent clicks', async () => {
  const h = setup();
  h.deps.readStatus = async () => ({ ...status(), eligible: false });
  const operations = createResetGrantOperations(h.deps);
  const first = operations.run('account', 'a', grant.id);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('busy');
  await expect(first).rejects.toThrow('blocked');
  expect(h.ids).toHaveLength(0);
});

test('session change during profile read prevents POST and isolates journal', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  h.nextSession();
  expect(operations.inspect('account')).toBeUndefined();
  h.deps.readOrganization = async () => {
    h.nextSession();
    return organization;
  };
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('session');
  expect(h.ids).toHaveLength(1);
});

test('retry binds original organization', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  h.deps.readOrganization = async () => 'aaaaaaaa-2222-3333-4444-555555555555';
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('identity');
  expect(h.ids).toHaveLength(1);
});

test('a retry refusal keeps the ambiguous original operation open', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  h.deps.claim = async (_auth, _grant, id) => {
    h.ids.push(id);
    return { code: 'not_limited', reason: null };
  };
  expect(await operations.run('account', 'a', grant.id)).toEqual({
    code: 'not_limited',
    reason: null,
    unresolved: true,
  });
  expect(operations.inspect('account')?.code).toBeUndefined();
  h.deps.claim = async (_auth, _grant, id) => {
    h.ids.push(id);
    return { code: 'already_used', reason: null };
  };
  expect(await operations.run('account', 'a', grant.id)).toEqual({
    code: 'already_used',
    reason: null,
    unresolved: false,
  });
  expect(h.ids).toEqual(['request-1', 'request-1', 'request-1']);
  expect(h.cleared).toEqual(['a']);
});

test('no retry after the deadline expires during profile lookup', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow();
  h.deps.readOrganization = async () => {
    h.advance();
    return organization;
  };
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('expired');
  expect(h.ids).toHaveLength(1);
});

test('date, pause, limit, balance, usability and cooldown gates refuse new spending', async () => {
  for (const fields of [
    { paused: true },
    { resetsLeft: 0 },
    { usableNow: false },
    { startsAt: '2099-01-01T00:00:00Z' },
    { endsAt: '1970-01-01T00:00:00Z' },
  ]) {
    const h = setup();
    h.deps.readStatus = async () => ({
      ...status(),
      grants: [{ ...status().grants[0], ...fields }],
    });
    await expect(createResetGrantOperations(h.deps).run('account', 'a', grant.id)).rejects.toThrow(
      'blocked'
    );
    expect(h.ids).toHaveLength(0);
  }
  for (const fields of [{ atLimit: false }, { cooldownUntil: '2099-01-01T00:00:00Z' }]) {
    const h = setup();
    h.deps.readStatus = async () => ({ ...status(), ...fields });
    await expect(createResetGrantOperations(h.deps).run('account', 'a', grant.id)).rejects.toThrow(
      'blocked'
    );
    expect(h.ids).toHaveLength(0);
  }
});

test('a stale claim answer cannot settle the replacement session operation', async () => {
  const h = setup();
  const operations = createResetGrantOperations(h.deps);
  h.deps.claim = async () => {
    h.nextSession();
    expect(operations.inspect('account')).toBeUndefined();
    return { code: 'reset', reason: null };
  };
  await expect(operations.run('account', 'a', grant.id)).rejects.toThrow('session');
  expect(operations.inspect('account')).toBeUndefined();
});

test('preflight read failures identify the stage without exposing upstream details', async () => {
  for (const stage of ['organization', 'status'] as const) {
    for (const failure of [new Error('SECRET'), new AnthropicResetGrantError('auth')]) {
      const h = setup();
      const fail = async (): Promise<never> => {
        throw failure;
      };
      if (stage === 'organization') h.deps.readOrganization = fail;
      else h.deps.readStatus = fail;
      const operations = createResetGrantOperations(h.deps);
      try {
        await operations.run('account', 'a', grant.id);
        throw new Error('Expected preflight failure');
      } catch (error) {
        expect(error).toBeInstanceOf(ResetGrantPreflightError);
        expect((error as ResetGrantPreflightError).stage).toBe(stage);
        expect((error as Error).message).not.toContain('SECRET');
        expect(resetGrantFailureMessageKey(error)).toBe(`claude_reset.failure_${stage}`);
      }
      expect(h.ids).toHaveLength(0);
      expect(operations.inspect('account')).toBeUndefined();
    }
  }
  expect(resetGrantFailureMessageKey(new Error('SECRET'))).toBe('claude_reset.blocked');
});

test('request ID generation failure is diagnosed before journaling or dispatch', async () => {
  const h = setup();
  h.deps.requestId = () => {
    throw new Error('crypto unavailable');
  };
  const operations = createResetGrantOperations(h.deps);
  await expect(operations.run('account', 'a', grant.id)).rejects.toMatchObject({
    stage: 'request_id',
    reason: 'generation_failed',
  });
  expect(operations.inspect('account')).toBeUndefined();
  expect(h.ids).toHaveLength(0);
});

test('expiry and cooldown failures have distinct safe diagnostic codes', async () => {
  for (const [fields, reason] of [
    [{ startsAt: '2099-01-01T00:00:00Z' }, 'blocked_not_started'],
    [{ endsAt: '1970-01-01T00:00:00Z' }, 'blocked_grant_expired'],
    [{ paused: true }, 'blocked_paused'],
  ] as const) {
    const h = setup();
    h.deps.readStatus = async () => ({
      ...status(),
      grants: [{ ...status().grants[0], ...fields }],
    });
    await expect(
      createResetGrantOperations(h.deps).run('account', 'a', grant.id)
    ).rejects.toMatchObject({
      stage: 'eligibility',
      reason,
    });
    expect(h.ids).toHaveLength(0);
  }
  const h = setup();
  h.deps.readStatus = async () => ({ ...status(), cooldownUntil: '2099-01-01T00:00:00Z' });
  await expect(
    createResetGrantOperations(h.deps).run('account', 'a', grant.id)
  ).rejects.toMatchObject({
    stage: 'eligibility',
    reason: 'blocked_cooldown',
  });
  expect(h.ids).toHaveLength(0);
});

test('read authentication refusals retain a safe diagnostic code', async () => {
  for (const statusCode of [401, 403]) {
    apiCallApi.request = async () => ({ statusCode, header: {}, body: {}, bodyText: '' });
    await expect(readClaudeOrganization('a')).rejects.toMatchObject({ code: 'auth' });
    await expect(readClaudeResetGrants('a')).rejects.toMatchObject({ code: 'auth' });
  }
});

test('all grant messages and confirmation are translated', () => {
  const locales = [en.claude_reset as unknown as Record<string, string>];
  for (const locale of locales) {
    expect(Object.keys(locale).sort()).toEqual(Object.keys(locales[0]).sort());
    for (const stage of ['organization', 'status', 'eligibility', 'request_id', 'operation']) {
      expect(locale[`failure_${stage}`]).toContain('{{code}}');
    }
    expect(locale.retry_confirm).toContain('{{name}}');
    for (const key of [...ANTHROPIC_RESET_RESULTS, 'rate_limited', 'unknown', 'expired']) {
      expect(typeof locale[key]).toBe('string');
    }
  }
});

test('cooldown clear failures reuse existing messages without new locale keys', async () => {
  const hook = await Bun.file(
    'src/features/taproot-quota/live/providers/claude/ClaudeResetGrants.tsx'
  ).text();
  expect(hook).toContain("answer.code === 'cooldown_clear_failed'");
  expect(hook).toContain("t('auth_files.cooldown_reset_failed', {");
  expect(hook).toContain("message: t('common.unknown_error')");
  const locale = en;
  expect(locale.claude_reset.cooldown_clear_failed).toBeUndefined();
  expect(locale.auth_files.cooldown_reset_failed).toContain('{{name}}');
  expect(locale.auth_files.cooldown_reset_failed).toContain('{{message}}');
  expect(typeof locale.common.unknown_error).toBe('string');
});

test('account reads map upstream 429 to a sanitized typed rate-limit failure', async () => {
  let calls = 0;
  apiCallApi.request = async () => {
    calls += 1;
    return { statusCode: 429, body: 'private upstream detail', bodyText: '', header: {} };
  };
  for (const read of [readClaudeResetGrants, readClaudeOrganization]) {
    await expect(read('index')).rejects.toMatchObject({
      name: 'AnthropicResetGrantError',
      code: 'rate_limited',
      message: 'Anthropic reset-grant read failed (rate_limited)',
    });
  }
  expect(calls).toBe(2); // Neither read retries.
});
