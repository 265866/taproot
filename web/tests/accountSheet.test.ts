/** Manage in a DOM (happy-dom), because its dialog renders nothing in static markup. */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { UseAuthFilesModelsResult } from '@/features/authFiles/hooks/useAuthFilesModels';
import type {
  PrefixProxyEditorState,
  UseAuthFilesPrefixProxyEditorResult,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import type { QuotaFileEntry } from '@/features/taproot-quota/live/logic';
import type { QuotaAccount } from '@/features/taproot-quota/model/fromApi';
import type { QuotaRefresh } from '@/features/taproot-quota/useQuotaRefresh';
import type { AuthFileItem } from '@/types/authFile';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const { default: i18n } = await import('@/i18n');
const { useAuthStore } = await import('@/stores');
const { usePrivacyStore } = await import('@/stores/usePrivacyStore');
const { CLAUDE, CODEX, FILES, GROUPS, NEW_FILE, NOW, leaks } =
  await import('./helpers/accountsPage');
const { mergeAccountGroups } = await import('@/features/accounts/model');
const { classifyQuotaFiles } = await import('@/features/taproot-quota/live/logic');
const { apiClient } = await import('@/services/api/client');
const { AccountSheet } = await import('@/features/accounts/components/AccountSheet');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(async () => {
  await i18n.changeLanguage('en');
  useAuthStore.setState({ connectionStatus: 'connected' });
});
// Manage reads the account's grants as it opens; nothing here answers.
const client = Object.getPrototypeOf(apiClient) as typeof apiClient;
const reads = [
  spyOn(client, 'get').mockImplementation(() => new Promise(() => {})),
  spyOn(client, 'post').mockImplementation(() => new Promise(() => {})),
];
let unmount = () => {};
afterEach(() => {
  unmount();
  usePrivacyStore.setState({ showEmails: false });
});
afterAll(() => {
  for (const read of reads) read.mockRestore();
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

const editorState = (file: AuthFileItem): PrefixProxyEditorState => ({
  fileName: file.name,
  fileInfoText: JSON.stringify(file),
  loading: false,
  saving: false,
  error: null,
  originalText: JSON.stringify({ type: 'claude', email: file.email }),
  rawText: JSON.stringify({ type: 'claude', email: file.email }),
  invalidContentPreview: '',
  json: { type: 'claude', email: file.email },
  providerKey: 'claude',
  prefix: '',
  proxyUrl: '',
  priority: '10',
  weight: '',
  weightError: null,
  disableCooling: false,
  disableCoolingTouched: false,
  websockets: false,
  websocketsTouched: false,
  usingApi: false,
  usingApiTouched: false,
  note: 'Shared with ops-person@example.org',
  noteTouched: false,
  excludedModelsText: '',
  excludedModelsTouched: false,
  headersText: '',
  headersTouched: false,
  headersError: null,
});

const renderSheet = async (
  file: AuthFileItem,
  editing = false,
  overrides: { account?: QuotaAccount; liveEntry?: QuotaFileEntry } = {}
) => {
  const account =
    overrides.account ??
    mergeAccountGroups(GROUPS, FILES, true)
      .flatMap((group) => group.accounts)
      .find((a) => a.authIndex === file.authIndex)!;
  const noop = () => {};
  const asyncNoop = async () => {};
  const models: UseAuthFilesModelsResult = {
    modelsOpen: false,
    modelsLoading: false,
    modelsList: [],
    modelsFileName: '',
    modelsFileType: '',
    modelsError: null,
    showModels: asyncNoop,
    closeModels: noop,
    invalidateModels: noop,
  };
  const editor: UseAuthFilesPrefixProxyEditorResult = {
    prefixProxyEditor: editing ? editorState(file) : null,
    prefixProxyUpdatedText: editing ? JSON.stringify({ type: 'claude', email: file.email }) : '',
    prefixProxyDirty: false,
    openPrefixProxyEditor: asyncNoop,
    closePrefixProxyEditor: noop,
    handlePrefixProxyChange: noop,
    handlePrefixProxySave: asyncNoop,
  };
  const refresh: QuotaRefresh = {
    busy: new Set(),
    allRunning: false,
    tokens: {},
    refreshOne: asyncNoop,
    refreshAll: asyncNoop,
  };
  const root = createRoot(document.createElement('div'));
  unmount = () => act(() => root.unmount());
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(AccountSheet, {
          open: true,
          account,
          file,
          liveEntry: overrides.liveEntry,
          orphaned: false,
          now: NOW,
          disableControls: false,
          statusData: null,
          refresh,
          actions: {
            deleting: null,
            statusUpdating: {},
            manualRefreshing: {},
            cooldownResetting: {},
            handleStatusToggle: asyncNoop,
            handleManualRefresh: asyncNoop,
            handleCooldownReset: noop,
            handleDownload: asyncNoop,
            handleDelete: noop,
          },
          models,
          editor,
          onCopyText: noop,
          onClose: noop,
        })
      )
    )
  );
  return document.body.innerHTML;
};

describe('Manage sheet', () => {
  test('opens with every per-account action', async () => {
    const html = await renderSheet(CLAUDE);
    expect(html).toContain('role="dialog"');
    for (const text of [
      'Quota and resets',
      'Weekly · all models',
      'Checking reset grants…',
      'Refresh quota',
      'Health',
      'Recent requests',
      'Models',
      'Credential',
      'Refresh OAuth credential',
      'Download',
      'Delete',
      'Advanced settings',
      'Load settings',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/role="switch"[^>]*aria-checked="true" aria-label="Enabled"/);
    expect(html).toContain('61% <small>left</small>');
  });

  test('masks the title, file name, note, status, and settings while emails are hidden', async () => {
    const html = await renderSheet(CLAUDE, true);
    expect(leaks(html)).toEqual([]);
    expect(html).toContain('an•••1@m•••.org');
    expect(html).toContain('claude-ab12cd34-an•••1@m•••.org.json');
    expect(html).toContain('Shared with op•••n@e•••.org');
    expect(html).toContain('refresh failed for an•••1@m•••.org');
    // The advanced settings form is open: its JSON views are masked too.
    expect(html).toContain('Proxy URL');
  });

  test('shows everything after the toggle', async () => {
    usePrivacyStore.getState().toggleShowEmails();
    const html = await renderSheet(CLAUDE, true);
    expect(html).toContain('anthropic1@mail.example.org');
    expect(html).toContain('claude-ab12cd34-anthropic1@mail.example.org.json');
    expect(html).toContain('Shared with ops-person@example.org');
  });

  test('an account taproot has not listed yet still opens, without recorded quota', async () => {
    const html = await renderSheet(NEW_FILE);
    expect(html).toContain('ze•••a@m•••.com');
    expect(html).toContain('No quota reported yet.');
    expect(html).toContain('Delete');
    expect(leaks(html)).toEqual([]);
  });
});

describe('Manage sheet file names', () => {
  test('keep a Codex plan suffix readable while masking its email', async () => {
    const html = await renderSheet(CODEX);
    expect(leaks(html)).toEqual([]);
    expect(html).toContain('codex-1a2b3c4d-se•••n@e•••.com-team.json');
  });
});

describe('Codex reset credits', () => {
  test('Manage shows the live Codex card, which holds reset credits, beside recorded quota', async () => {
    const file: AuthFileItem = { ...CODEX, disabled: false };
    const [liveEntry] = classifyQuotaFiles([file]);
    expect(liveEntry?.type).toBe('codex');
    const account: QuotaAccount = {
      authIndex: 'a2',
      provider: 'codex',
      label: 'second.person@example.com',
      email: 'second.person@example.com',
      plan: 'team',
      disabled: false,
      lastSeen: null,
      windows: [
        {
          window: 'codex_secondary',
          utilization: 0.5,
          resetsAt: NOW + 86_400_000,
          observedAt: NOW - 60_000,
          periodMs: 7 * 86_400_000,
        },
      ],
      series: [],
    };
    const html = await renderSheet(file, false, { account, liveEntry });
    expect(html).toContain('aria-label="7-day limit: 50% remaining"');
    expect(html).toContain('Click here to refresh quota');
    // Codex resets come from the live card, so Manage offers no disabled stand-in.
    expect(html).not.toContain('This provider has no reset grants.');
    expect(html).toContain('Refresh quota');
    expect(leaks(html)).toEqual([]);
  });
});
