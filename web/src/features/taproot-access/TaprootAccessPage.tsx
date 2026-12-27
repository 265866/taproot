import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  Badge,
  Button,
  Callout,
  CodeText,
  CopyButton,
  DataTable,
  IconButton,
  IconPencil,
  IconPlus,
  List,
  ListRow,
  MetaRow,
  Page,
  SaveBar,
  SearchField,
  Section,
  Switch,
  TextField,
  type TableColumn,
  type TableGroup,
  type TableRowState,
} from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { readAccessFocus } from '@/router/deepLinks';
import { UnclearAnswer } from '@/features/taproot-settings/answers';
import { useLeftPage } from '@/features/taproot-settings/useLeftPage';
import { useEmailMask } from '@/hooks/useEmailMask';
import {
  REFRESH_CANCELLED,
  REFRESH_OK,
  refreshFailed,
  useHeaderRefresh,
} from '@/hooks/useHeaderRefresh';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useFocusOnArrival } from '@/hooks/useFocusOnArrival';
import {
  TaprootApiError,
  taprootApi,
  type AccessDevice,
  type AccessDevices,
  type AccessRequest,
  type AddressGrant,
  type TaprootMe,
  type TaprootSettingsUpdate,
} from '@/services/api/taproot';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import {
  accessUpdate,
  adminLock,
  allowDefaults,
  allowUpdate,
  canRename,
  changeCount,
  deviceName,
  draftAfterSave,
  draftFrom,
  draftLabel,
  draftPermissions,
  enableAddress,
  isNew,
  labelFor,
  layoutDevices,
  matchesQuery,
  newAddress,
  ownDeviceId,
  proxyLock,
  rebaseDraft,
  runAllow,
  type AccessDraft,
  type AllowForm,
  type DeviceName,
  type DeviceSection,
  type Permissions,
  type SwitchLock,
} from './model/accessModel';
import styles from './TaprootAccessPage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

type Translate = ReturnType<typeof useTranslation>['t'];
type SetDraft = (update: (draft: AccessDraft | null) => AccessDraft | null) => void;

export function TaprootAccessPage() {
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  const frame = usePageFrame();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { mask } = useEmailMask();
  const [data, setData] = useState<AccessDevices | null>(null);
  const [me, setMe] = useState<TaprootMe | null>(null);
  const [draft, setDraft] = useState<AccessDraft | null>(null);
  const [query, setQuery] = useState('');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  // Relative times and New badges are as of the last load.
  const [now, setNow] = useState(() => Date.now());
  const dataRef = useRef<AccessDevices | null>(null);
  // Only the newest load lands, and a save makes loads already in flight stale, so a response
  // read before a save never replaces the page after it.
  const loadSeq = useRef(0);
  const left = useLeftPage();

  /** Loads the page. `draftFor` gives the draft for what was read, the saved state by default. */
  const load = useCallback(
    async (
      draftFor?: (before: AccessDevices, draft: AccessDraft, after: AccessDevices) => AccessDraft,
      keepError = false
    ) => {
      const seq = ++loadSeq.current;
      try {
        const [devices, who] = await Promise.all([taprootApi.accessDevices(), taprootApi.me()]);
        if (seq !== loadSeq.current) return REFRESH_CANCELLED;
        const before = dataRef.current;
        dataRef.current = devices;
        setData(devices);
        setMe(who);
        setNow(Date.now());
        setDraft((current) =>
          draftFor && before && current ? draftFor(before, current, devices) : draftFrom(devices)
        );
        setLoadError('');
        if (!keepError) setSaveError('');
        return REFRESH_OK;
      } catch (err: unknown) {
        if (seq !== loadSeq.current) return REFRESH_CANCELLED;
        setLoadError(getErrorMessage(err));
        return refreshFailed(err);
      }
    },
    []
  );
  useEffect(() => {
    void load();
  }, [load]);
  /** Reads again under the unsaved switches. */
  const reload = useCallback(() => load(rebaseDraft, true), [load]);
  useHeaderRefresh(reload);

  const changes = data && draft ? changeCount(data, draft) : 0;
  useUnsavedChangesGuard({
    shouldBlock: changes > 0,
    dialog: {
      title: t('taproot_access.unsaved_title'),
      message: t('taproot_access.unsaved_message'),
      confirmText: t('taproot_access.unsaved_confirm'),
      cancelText: t('taproot_access.unsaved_cancel'),
      variant: 'danger',
    },
  });

  /** Sends an access section. The answer has to carry the saved lists. */
  const put = async (access: NonNullable<TaprootSettingsUpdate['access']>) => {
    const saved = await taprootApi.putSettings({ access });
    if (!Array.isArray(saved?.access?.devices)) throw new UnclearAnswer(t);
  };

  const save = async () => {
    if (!data || !draft || saving) return;
    const result = accessUpdate(data, draft, me);
    if (!result.ok) {
      setSaveError(t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    setSaving(true);
    setSaveError('');
    loadSeq.current++;
    const fail = (message: string) => {
      setSaveError(message);
      if (left.current) showNotification(message, 'error');
    };
    try {
      await put(result.update);
      showNotification(t('taproot_access.saved'), 'success');
      await load((_, current, after) => draftAfterSave(draft, current, after));
    } catch (err: unknown) {
      if (err instanceof TaprootApiError && err.code === 'access_changed') {
        await reload();
        fail(t('taproot_access.errors.access_changed'));
      } else {
        if (err instanceof UnclearAnswer) await reload();
        fail(getErrorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  };

  /** Saves one request's grant; returns the message to show in its form, or null. */
  const allow = async (request: AccessRequest, form: AllowForm): Promise<string | null> => {
    if (!data) return null;
    const result = allowUpdate(data, request, form);
    if (!result.ok) {
      return t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' });
    }
    loadSeq.current++;
    const outcome = await runAllow({
      save: () => put(result.update),
      close: () => taprootApi.allowRequest(request.nodeId).then(() => undefined),
      reload: () => reload().then(() => undefined),
    });
    switch (outcome.kind) {
      case 'save_failed': {
        const message = getErrorMessage(outcome.error);
        if (outcome.error instanceof UnclearAnswer) await reload();
        if (left.current) showNotification(message, 'error');
        return message;
      }
      case 'saved_not_closed':
        showNotification(
          t('taproot_access.allow_not_closed', { message: getErrorMessage(outcome.error) }),
          'error'
        );
        return null;
      case 'allowed':
        showNotification(t('taproot_access.allowed'), 'success');
        return null;
    }
  };

  const deny = async (request: AccessRequest) => {
    loadSeq.current++;
    try {
      await taprootApi.dismissRequest(request.nodeId);
      showNotification(t('taproot_access.denied'), 'success');
      await reload();
    } catch (err: unknown) {
      showNotification(getErrorMessage(err), 'error');
    }
  };

  const loading = !data && !loadError;

  return (
    <Page
      {...frame}
      heading={t('taproot_access.title')}
      headerEnd={
        data ? (
          <SearchField
            value={query}
            onChange={setQuery}
            label={t('taproot_access.search_label')}
            placeholder={t('taproot_access.search_placeholder')}
          />
        ) : undefined
      }
    >
      {loadError && (
        <Callout tone="danger">
          {mask(t('taproot_access.load_failed', { message: loadError }))}
        </Callout>
      )}
      {loading && (
        <>
          <span className="visually-hidden" role="status">
            {t('taproot_access.loading')}
          </span>
          <Section aria-label={t('taproot_access.title')} loading />
        </>
      )}
      {data && draft && (
        <AccessView
          data={data}
          me={me}
          draft={draft}
          setDraft={setDraft}
          query={query}
          now={now}
          saving={saving}
          saveError={saveError}
          onSave={() => void save()}
          onReset={() => {
            setDraft(draftFrom(data));
            setSaveError('');
          }}
          onAllow={allow}
          onDeny={deny}
          focusNodeId={readAccessFocus(searchParams)}
        />
      )}
    </Page>
  );
}

export interface AccessViewProps {
  data: AccessDevices;
  me: TaprootMe | null;
  draft: AccessDraft;
  setDraft: SetDraft;
  query: string;
  now: number;
  saving: boolean;
  saveError: string;
  onSave: () => void;
  onReset: () => void;
  onAllow: (request: AccessRequest, form: AllowForm) => Promise<string | null>;
  onDeny: (request: AccessRequest) => Promise<void>;
  /** Starts with the folded devices shown, for tests. */
  initiallyUnfolded?: boolean;
  /** A device's node ID whose request the page scrolls to and focuses (`?focus=`). */
  focusNodeId?: string | null;
}

/** One line of the table: a device, one that left the tailnet, or an address. */
type AccessRow =
  | {
      kind: 'device';
      key: string;
      device: AccessDevice;
      permissions: Permissions;
      label: string;
      renames: boolean;
      own: boolean;
      fresh: boolean;
      locks: { proxy: SwitchLock; admin: SwitchLock };
    }
  | { kind: 'gone'; key: string; device: AccessDevice; forgetting: boolean; since: string }
  | { kind: 'address'; key: string; address: AddressGrant; on: boolean };

const addressKey = (a: AddressGrant) => `${a.cidr}\n${a.note}`;
const rowKey = (row: AccessRow) => row.key;
const rowState = (row: AccessRow): TableRowState => ({
  fresh: (row.kind === 'device' && row.fresh) || undefined,
  muted: row.kind === 'gone' || undefined,
});

/** The loaded page: requests, the device table, and the save bar. */
export function AccessView({
  data,
  me,
  draft,
  setDraft,
  query,
  now,
  saving,
  saveError,
  onSave,
  onReset,
  onAllow,
  onDeny,
  initiallyUnfolded = false,
  focusNodeId = null,
}: AccessViewProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [unfolded, setUnfolded] = useState(initiallyUnfolded);
  const layout = useMemo(() => layoutDevices(data, me, query, now), [data, me, query, now]);
  const changes = changeCount(data, draft);
  const searching = query.trim() !== '';
  const showFolded = unfolded || searching;
  const nothingMatches =
    searching && layout.sections.length === 0 && layout.folded.length === 0 && !layout.removed;
  const noMatch = nothingMatches ? t('taproot_access.no_match', { query: query.trim() }) : '';
  const columns = useAccessColumns(setDraft, data.addresses);

  const deviceRow = (device: AccessDevice): AccessRow => ({
    kind: 'device',
    key: device.id,
    device,
    permissions: draftPermissions(device, draft),
    label: draftLabel(device, draft),
    renames: canRename(device, draft),
    own: device.id === ownDeviceId(me),
    fresh: isNew(device, now),
    locks: { proxy: proxyLock(device), admin: adminLock(device, me) },
  });
  const goneRow = (device: AccessDevice): AccessRow => ({
    kind: 'gone',
    key: device.id,
    device,
    forgetting: draft.forget.includes(device.id),
    since: device.missingSince
      ? t('taproot_access.gone_since', { when: relativeTime(device.missingSince, now) })
      : t('taproot_access.gone_unknown'),
  });

  const kept = new Set(draft.addresses.map(addressKey));
  // A saved address switched off stays listed until the draft is saved, so the switch can turn it
  // back on.
  const addresses = [
    ...draft.addresses,
    ...data.addresses.filter((a) => !kept.has(addressKey(a))),
  ].filter((a) => matchesQuery(`${a.cidr} ${a.note}`, query));

  const groups: TableGroup<AccessRow>[] = [
    ...layout.sections.map((section) => ({
      id: section.kind + section.login,
      title: <SectionTitle section={section} />,
      rows: section.devices.map(deviceRow),
    })),
    ...(layout.folded.length > 0
      ? [
          {
            id: 'folded',
            title: (
              <span className={styles.fold}>
                {t('taproot_access.folded', { count: layout.folded.length })}
                <span className={styles.foldAction}>
                  {t(showFolded ? 'taproot_access.hide' : 'taproot_access.show')}
                </span>
              </span>
            ),
            open: showFolded,
            onOpenChange: () => setUnfolded((open) => !open),
            rows: layout.folded.map(deviceRow),
          },
        ]
      : []),
    ...(layout.removed
      ? [
          {
            id: 'removed',
            title: t('taproot_access.removed'),
            rows: layout.removed.devices.map(goneRow),
          },
        ]
      : []),
    ...(noMatch ? [{ id: 'no-match', title: noMatch, rows: [] }] : []),
    {
      id: 'addresses',
      title: t('taproot_access.addresses'),
      end: <span className={styles.note}>{t('taproot_access.lock_reason.address_never')}</span>,
      rows: addresses.map((address) => ({
        kind: 'address' as const,
        key: `address:${addressKey(address)}`,
        address,
        on: kept.has(addressKey(address)),
      })),
      footer: <AddAddress saved={data.addresses} draft={draft} setDraft={setDraft} />,
    },
  ];

  return (
    <>
      {!data.enabled && (
        <Callout tone="warning" look="line" announce="soon">
          {t('taproot_access.disabled')}
        </Callout>
      )}
      {data.tailnetError && (
        <Callout tone="warning" look="line" announce="soon">
          {mask(t('taproot_access.tailnet_error', { message: data.tailnetError }))}
        </Callout>
      )}

      {data.requests.length > 0 && (
        <Section title={t('taproot_access.requests')}>
          <List label={t('taproot_access.requests')}>
            {data.requests.map((request) => (
              <RequestRow
                key={request.nodeId}
                request={request}
                device={data.devices.find((d) => d.id === request.nodeId)}
                now={now}
                disabled={!data.enabled}
                onAllow={onAllow}
                onDeny={onDeny}
                focused={request.nodeId === focusNodeId}
              />
            ))}
          </List>
        </Section>
      )}

      <span className="visually-hidden" role="status">
        {noMatch}
      </span>
      <Section aria-label={t('taproot_access.title')}>
        <DataTable
          label={t('taproot_access.title')}
          columns={columns}
          groups={groups}
          rowKey={rowKey}
          rowState={rowState}
          presorted
          cardsBelow={480}
        />
      </Section>

      {/* The bar is gone when a reload dropped every edit, and the reason has to stay. */}
      {saveError && changes === 0 && <Callout tone="danger">{mask(saveError)}</Callout>}
      <SaveBar
        open={changes > 0}
        status={t('taproot_access.unsaved', { count: changes })}
        saveLabel={t('taproot_access.save')}
        onSave={onSave}
        onDiscard={onReset}
        busy={saving}
        disabledReason={data.enabled ? undefined : t('taproot_access.disabled')}
        error={saveError ? mask(saveError) : undefined}
      />
    </>
  );
}

/** A device's name as the page shows it. */
function nameText(name: DeviceName, t: Translate): string {
  if (name.kind === 'named') return name.name;
  const { owner, address, suffix } = name;
  if (address) {
    return owner
      ? t('taproot_access.unnamed', { owner, address })
      : t('taproot_access.unnamed_no_owner', { address });
  }
  return owner
    ? t('taproot_access.unnamed_id', { owner, suffix })
    : t('taproot_access.unnamed_id_no_owner', { suffix });
}

function relativeTime(iso: string | null, now: number): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return '';
  const seconds = Math.round((at - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(seconds, 'second');
}

function RequestRow({
  request,
  device,
  now,
  disabled,
  onAllow,
  onDeny,
  focused,
}: {
  request: AccessRequest;
  /** The requesting device's row, when the page lists it. */
  device: AccessDevice | undefined;
  now: number;
  disabled: boolean;
  onAllow: AccessViewProps['onAllow'];
  onDeny: AccessViewProps['onDeny'];
  /** The page was opened for this request: scroll to it and focus it. */
  focused: boolean;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [form, setForm] = useState<AllowForm | null>(null);
  const [pending, setPending] = useState<'allow' | 'deny' | null>(null);
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLSpanElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const editing = form !== null;
  useFocusOnArrival(nameRef, focused);
  useEffect(() => {
    if (editing) fieldRef.current?.focus();
  }, [editing]);
  const name = mask(
    nameText(
      deviceName({
        label: device?.label ?? '',
        name: request.name,
        ownerName: request.ownerName,
        login: request.login,
        id: request.nodeId,
        // The device entry from the same read; none when the read did not list it.
        addresses: device?.addresses ?? [],
      }),
      t
    )
  );
  // A device may name itself anything, so the request also shows what Tailscale says it is.
  const selfNamed = !!device && !device.label && !!request.name && request.name !== device.name;
  const facts = [
    mask(request.login),
    request.client,
    relativeTime(request.lastSeen, now),
    t('taproot_access.request_count', { count: request.count }),
    selfNamed && device.name ? t('taproot_access.tailscale_name', { name: device.name }) : '',
    device?.addresses[0] ?? '',
    t('taproot_access.request_id', { id: request.nodeId }),
  ].filter(Boolean);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || pending) return;
    setPending('allow');
    const failure = await onAllow(request, form);
    setPending(null);
    if (failure) setError(failure);
  };
  const deny = async () => {
    setPending('deny');
    await onDeny(request);
    setPending(null);
  };

  return (
    <ListRow
      selected={focused || undefined}
      title={
        <span
          ref={nameRef}
          className={styles.text}
          tabIndex={focused ? -1 : undefined}
          data-focused={focused || undefined}
        >
          {name}
        </span>
      }
      tags={
        <>
          {request.outside && <Badge outline>{t('taproot_access.other_tailnet')}</Badge>}
          {request.asked === 'admin' && (
            <Badge outline>{t('taproot_access.wants_dashboard')}</Badge>
          )}
          {selfNamed && <Badge outline>{t('taproot_access.self_named')}</Badge>}
        </>
      }
      detail={
        <MetaRow>
          {facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </MetaRow>
      }
      actions={
        form ? undefined : (
          <>
            <Button
              size="sm"
              variant="primary"
              disabled={disabled || pending === 'deny'}
              busy={pending === 'allow'}
              aria-label={t('taproot_access.allow_label', { name })}
              onClick={() => setForm(allowDefaults(request, device))}
            >
              {t('taproot_access.allow')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || pending === 'allow'}
              busy={pending === 'deny'}
              aria-label={t('taproot_access.deny_label', { name })}
              onClick={() => void deny()}
            >
              {t('taproot_access.deny')}
            </Button>
          </>
        )
      }
      below={
        form ? (
          <form
            className={styles.form}
            aria-label={t('taproot_access.allow_label', { name })}
            onSubmit={(event) => void submit(event)}
          >
            <span className={styles.field}>
              <TextField
                ref={fieldRef}
                size="sm"
                value={form.name}
                onValueChange={(value) => setForm({ ...form, name: value })}
                aria-label={t('taproot_access.name_label')}
                placeholder={t('taproot_access.name_label')}
                autoComplete="off"
                maxLength={64}
              />
            </span>
            <Switch
              size="sm"
              checked={form.proxy}
              onChange={(proxy) => setForm({ ...form, proxy })}
              label={t('taproot_access.proxy')}
            />
            <Switch
              size="sm"
              checked={form.admin}
              onChange={(admin) => setForm({ ...form, admin })}
              label={t('taproot_access.admin')}
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              busy={pending === 'allow'}
              disabled={!form.proxy && !form.admin}
            >
              {t('taproot_access.allow')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setForm(null);
                setError('');
              }}
            >
              {t('taproot_access.cancel')}
            </Button>
            {error && (
              <p className={styles.error} role="alert">
                {mask(error)}
              </p>
            )}
          </form>
        ) : undefined
      }
    />
  );
}

function SectionTitle({ section }: { section: DeviceSection }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  if (section.kind !== 'person') return t(`taproot_access.${section.kind}`);
  const named = section.ownerName && section.ownerName !== section.login;
  return (
    <span className={styles.name}>
      <span>{mask(named ? section.ownerName : section.login)}</span>
      {named && <span className={styles.note}>{mask(section.login)}</span>}
      {section.outside && <Badge outline>{t('taproot_access.other_tailnet')}</Badge>}
    </span>
  );
}

const LOCK_NOTES: Record<NonNullable<SwitchLock>, string> = {
  server_always: 'always',
  server_never: 'never',
  needed_by_you: 'needed_by_you',
  address_never: 'never',
};

const OS_NAMES: Record<string, string> = {
  linux: 'Linux',
  windows: 'Windows',
  macos: 'macOS',
  ios: 'iOS',
  ipados: 'iPadOS',
  android: 'Android',
  freebsd: 'FreeBSD',
  openbsd: 'OpenBSD',
  tvos: 'tvOS',
};

/** The name's tooltip: the Tailscale name under a label, the OS, and the full MagicDNS name. */
function nameTitle(device: AccessDevice): string {
  return [
    device.label && device.name !== device.label ? device.name : '',
    OS_NAMES[device.os.toLowerCase()] ?? device.os,
    device.dnsName,
  ]
    .filter(Boolean)
    .join(' · ');
}

type DeviceRow = Extract<AccessRow, { kind: 'device' }>;

function DeviceCell({ row, setDraft }: { row: DeviceRow; setDraft: SetDraft }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { device, label } = row;
  const name = mask(nameText(deviceName({ ...device, label }), t));
  const title = nameTitle({ ...device, label });
  const badges = (
    <>
      {row.own && <Badge outline>{t('taproot_access.this_device')}</Badge>}
      {device.server && <Badge outline>{t('taproot_access.this_server')}</Badge>}
      {row.fresh && <Badge tone="info">{t('taproot_access.new')}</Badge>}
    </>
  );
  if (!row.renames) {
    return (
      <span className={styles.name} title={title || undefined}>
        {name}
        {badges}
      </span>
    );
  }
  return (
    <NameEditor
      name={name}
      label={label}
      tailscaleName={device.name}
      title={title}
      badges={badges}
      onRename={(next) =>
        setDraft((d) => d && { ...d, labels: { ...d.labels, [device.id]: next } })
      }
    />
  );
}

function DeviceSwitch({
  row,
  permission,
  setDraft,
}: {
  row: DeviceRow;
  permission: keyof Permissions;
  setDraft: SetDraft;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { device, permissions } = row;
  const name = mask(nameText(deviceName({ ...device, label: row.label }), t));
  const lock = row.locks[permission];
  return (
    <Switch
      size="sm"
      hideLabel
      checked={permissions[permission]}
      label={t(`taproot_access.${permission}_label`, { name })}
      lockedReason={lock ? t(`taproot_access.${LOCK_NOTES[lock]}`) : undefined}
      onChange={(value) =>
        setDraft(
          (d) =>
            d && {
              ...d,
              devices: { ...d.devices, [device.id]: { ...permissions, [permission]: value } },
            }
        )
      }
    />
  );
}

function DeviceId({ device, name }: { device: AccessDevice; name: string }) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  return (
    <span className={styles.id}>
      <CodeText overflow="nowrap">{device.id}</CodeText>
      <CopyButton
        size="sm"
        value={device.id}
        label={t('taproot_access.copy_id', { name })}
        onCopied={() => showNotification(t('taproot_access.copied', { id: device.id }), 'success')}
        onFailed={() => showNotification(t('taproot_access.copy_failed'), 'error')}
      />
    </span>
  );
}

function ForgetButton({
  device,
  forgetting,
  setDraft,
}: {
  device: AccessDevice;
  forgetting: boolean;
  setDraft: SetDraft;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const name = mask(device.label || device.name || device.id);
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={t(forgetting ? 'taproot_access.keep_label' : 'taproot_access.forget_label', {
        name,
      })}
      onClick={() =>
        setDraft(
          (d) =>
            d && {
              ...d,
              forget: forgetting
                ? d.forget.filter((id) => id !== device.id)
                : [...d.forget, device.id],
            }
        )
      }
    >
      {t(forgetting ? 'taproot_access.keep' : 'taproot_access.forget')}
    </Button>
  );
}

function useAccessColumns(setDraft: SetDraft, saved: AddressGrant[]): TableColumn<AccessRow>[] {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  return useMemo(() => {
    const toggle = (address: AddressGrant, on: boolean) =>
      setDraft(
        (d) =>
          d && {
            ...d,
            addresses: on
              ? enableAddress(saved, d.addresses, address)
              : d.addresses.filter((a) => addressKey(a) !== addressKey(address)),
          }
      );
    /** Why a switch is locked, in full. Beside the switch there is room for a word. */
    const reasons = (row: AccessRow): string => {
      if (row.kind !== 'device') return '';
      return [row.locks.proxy, row.locks.admin]
        .filter((lock) => lock !== null)
        .map((lock) => t(`taproot_access.lock_reason.${lock}`))
        .join(' ');
    };
    return [
      {
        id: 'device',
        header: t('taproot_access.column_device'),
        width: '2fr',
        wrap: true,
        cell: (row) => {
          if (row.kind === 'device') return <DeviceCell row={row} setDraft={setDraft} />;
          if (row.kind === 'gone') {
            return (
              <span className={styles.name}>
                {mask(row.device.label || row.device.name || row.device.id)}
                <span className={styles.note}>
                  {row.forgetting ? t('taproot_access.will_forget') : row.since}
                </span>
                <ForgetButton device={row.device} forgetting={row.forgetting} setDraft={setDraft} />
              </span>
            );
          }
          return (
            <span className={styles.name}>
              {row.address.cidr}
              {row.address.note && <span className={styles.note}>{row.address.note}</span>}
            </span>
          );
        },
        under: (row) => {
          const why = reasons(row);
          return why ? why : null;
        },
      },
      {
        id: 'id',
        header: t('taproot_access.column_id'),
        width: '1fr',
        priority: 2,
        // A phone has no room for it, as before.
        card: false,
        cell: (row) => {
          if (row.kind === 'address') return t('taproot_access.no_id');
          if (row.kind === 'gone') return <CodeText muted>{row.device.id}</CodeText>;
          const { device, label } = row;
          return (
            <DeviceId device={device} name={mask(nameText(deviceName({ ...device, label }), t))} />
          );
        },
      },
      {
        id: 'proxy',
        header: t('taproot_access.proxy'),
        width: '0.5fr',
        wrap: true,
        card: { line: 2, label: true },
        cell: (row) => {
          if (row.kind === 'device') {
            return <DeviceSwitch row={row} permission="proxy" setDraft={setDraft} />;
          }
          if (row.kind === 'gone') return null;
          return (
            <Switch
              size="sm"
              hideLabel
              checked={row.on}
              label={t('taproot_access.proxy_label', { name: row.address.cidr })}
              onChange={(on) => toggle(row.address, on)}
            />
          );
        },
      },
      {
        id: 'admin',
        header: t('taproot_access.admin'),
        width: '0.6fr',
        wrap: true,
        card: { line: 2, side: 'end', label: true },
        cell: (row) => {
          if (row.kind === 'device') {
            return <DeviceSwitch row={row} permission="admin" setDraft={setDraft} />;
          }
          if (row.kind === 'gone') return null;
          return (
            <Switch
              size="sm"
              hideLabel
              checked={false}
              label={t('taproot_access.admin_label', { name: row.address.cidr })}
              lockedReason={t('taproot_access.never')}
              onChange={() => undefined}
            />
          );
        },
      },
    ];
  }, [t, mask, setDraft, saved]);
}

/**
 * A device's name with a pencil that edits its label in place. Enter or leaving the field stages
 * the name in the draft, which the save bar saves; Escape cancels. An empty name clears the label,
 * so the row shows the Tailscale name again.
 */
function NameEditor({
  name,
  label,
  tailscaleName,
  title,
  badges,
  onRename,
}: {
  name: string;
  label: string;
  tailscaleName: string;
  title: string;
  badges: ReactNode;
  onRename: (label: string) => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const errorId = useId();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState('');
  // Set once Enter or Escape closed the field, so the blur that follows does nothing.
  const closed = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const editing = value !== null;
  useEffect(() => {
    if (editing) {
      field.current?.focus();
    } else if (refocus.current) {
      refocus.current = false;
      pencil.current?.focus();
    }
  }, [editing]);

  const close = (focusPencil: boolean) => {
    closed.current = true;
    refocus.current = focusPencil;
    setValue(null);
    setError('');
  };
  const commit = (focusPencil: boolean) => {
    if (value === null || closed.current) return;
    const result = labelFor(value, tailscaleName);
    if (!result.ok) {
      setError(t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    if (result.update !== label) onRename(result.update);
    close(focusPencil);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  };

  if (value !== null) {
    return (
      <span className={styles.edit}>
        <TextField
          ref={field}
          size="sm"
          value={value}
          onValueChange={(next) => {
            setValue(next);
            setError('');
          }}
          onKeyDown={onKeyDown}
          onBlur={() => commit(false)}
          placeholder={tailscaleName}
          aria-label={t('taproot_access.name_for', { name })}
          invalid={error !== ''}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        {error && (
          <span id={errorId} className={styles.error} role="alert">
            {mask(error)}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={styles.name} title={title || undefined}>
      {name}
      <IconButton
        ref={pencil as Ref<HTMLAnchorElement | HTMLButtonElement>}
        size="sm"
        label={t('taproot_access.rename', { name })}
        icon={<IconPencil size={14} />}
        onClick={() => {
          closed.current = false;
          setValue(label || tailscaleName);
        }}
      />
      {badges}
    </span>
  );
}

/** The last line of the addresses: a button that becomes a form for one more. */
function AddAddress({
  saved,
  draft,
  setDraft,
}: {
  saved: AddressGrant[];
  draft: AccessDraft;
  setDraft: SetDraft;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const field = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [cidr, setCidr] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (adding) field.current?.focus();
  }, [adding]);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!cidr.trim()) return;
    const result = newAddress(cidr, note, draft, saved);
    if (!result.ok) {
      setError(t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    setDraft((d) => d && { ...d, addresses: [...d.addresses, result.update] });
    setCidr('');
    setNote('');
    setError('');
    setAdding(false);
  };

  if (!adding) {
    return (
      <Button
        size="sm"
        variant="link"
        icon={<IconPlus size={14} />}
        onClick={() => setAdding(true)}
      >
        {t('taproot_access.add_address')}
      </Button>
    );
  }
  return (
    <form className={styles.form} aria-label={t('taproot_access.add_address')} onSubmit={add}>
      <span className={styles.field}>
        <TextField
          ref={field}
          size="sm"
          value={cidr}
          onValueChange={setCidr}
          aria-label={t('taproot_access.address_label')}
          placeholder={t('taproot_access.address_placeholder')}
          autoComplete="off"
          spellCheck={false}
        />
      </span>
      <span className={styles.field}>
        <TextField
          size="sm"
          value={note}
          onValueChange={setNote}
          aria-label={t('taproot_access.note_label')}
          placeholder={t('taproot_access.note_placeholder')}
          autoComplete="off"
        />
      </span>
      <Button type="submit" size="sm" disabled={!cidr.trim()}>
        {t('taproot_access.add')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setAdding(false);
          setError('');
        }}
      >
        {t('taproot_access.cancel')}
      </Button>
      {error && (
        <p className={styles.error} role="alert">
          {mask(error)}
        </p>
      )}
    </form>
  );
}
