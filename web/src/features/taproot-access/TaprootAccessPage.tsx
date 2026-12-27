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
  type TextFieldProps,
} from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { readAccessFocus } from '@/router/deepLinks';
import { UnclearAnswer } from '@/features/taproot-settings/answers';
import { useLeftPage } from '@/features/taproot-settings/useLeftPage';
import { MaskedValueChip } from '@/components/common/MaskedValueChip';
import { useMaskableField } from '@/features/taproot-logs/hooks/useMaskableField';
import { useEmailMask, useHidesValue } from '@/hooks/useEmailMask';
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
  decide,
  deviceName,
  draftAddresses,
  draftFrom,
  draftLabel,
  draftPermissions,
  heldCount,
  isNew,
  labelFor,
  layoutDevices,
  matchesQuery,
  newAddress,
  openQuestions,
  openRequest,
  ownDeviceId,
  proxyLock,
  questionCount,
  runAllow,
  setAddress,
  setForget,
  setLabel,
  sameQuestion,
  setPermission,
  stillStands,
  type AccessDraft,
  type AllowForm,
  type AskedRequest,
  type DeviceEdits,
  type DeviceName,
  type DeviceSection,
  type DraftAddress,
  type EditField,
  type Permissions,
  type SwitchLock,
} from './model/accessModel';
import { checkedMe, isWhole, readAccess } from './readAccess';
import {
  afterEdit,
  afterFailedSave,
  afterRead,
  afterSave,
  duringSave,
  isStored,
  shownLists,
  type AccessState,
  type SaveFailure,
} from './model/accessState';
import styles from './TaprootAccessPage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

type Translate = ReturnType<typeof useTranslation>['t'];
type SetDraft = (update: (draft: AccessDraft) => AccessDraft) => void;

/** A write that was not sent, and why. */
class NotSent extends Error {}
/** Not sent, because the request is not as somebody was asked about it. */
class AskedChanged extends NotSent {}

/** Only taproot's own answer says that a save changed nothing. */
function saveFailure(error: unknown): SaveFailure {
  if (error instanceof NotSent) return 'refused';
  if (!(error instanceof TaprootApiError) || error.code === 'http_error') return 'unclear';
  return error.code === 'access_changed' ? 'outdated' : 'refused';
}

export function TaprootAccessPage() {
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  const frame = usePageFrame();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { mask } = useEmailMask();
  const [loaded, setLoaded] = useState<AccessState | null>(null);
  // The state as of now, for a write that first waits for a read.
  const latest = useRef(loaded);
  const change = useCallback((next: (state: AccessState | null) => AccessState | null) => {
    latest.current = next(latest.current);
    setLoaded(latest.current);
  }, []);
  const [me, setMe] = useState<TaprootMe | null>(null);
  const [query, setQuery] = useState('');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  // Relative times and New badges are as of the last load.
  const [now, setNow] = useState(() => Date.now());
  // Only the newest load lands, and a save makes loads already in flight stale, so a response
  // read before a save never replaces the page after it.
  const loadSeq = useRef(0);
  const left = useLeftPage();

  /** Reads the lists under the edits, which stay as they are. */
  const load = useCallback(
    async (keepError = false) => {
      const seq = ++loadSeq.current;
      try {
        const [data, me] = await Promise.all([readAccess(t), taprootApi.me()]);
        if (seq !== loadSeq.current) return REFRESH_CANCELLED;
        const who = checkedMe(me, t);
        change((current) => afterRead(current, data));
        setMe(who);
        setNow(Date.now());
        setLoadError('');
        if (!keepError) setSaveError('');
        return REFRESH_OK;
      } catch (err: unknown) {
        if (seq !== loadSeq.current) return REFRESH_CANCELLED;
        setLoadError(getErrorMessage(err));
        return refreshFailed(err);
      }
    },
    [change, t]
  );
  useEffect(() => {
    void load();
  }, [load]);
  const reload = useCallback(() => load(true), [load]);
  useHeaderRefresh(reload);

  const setDraft: SetDraft = useCallback(
    (update) => change((current) => current && afterEdit(current, update)),
    [change]
  );
  const data = loaded?.data;
  const shown = useMemo(() => loaded && shownLists(loaded), [loaded]);
  const sending = loaded?.sent ? changeCount(loaded.data, loaded.sent) : 0;
  useUnsavedChangesGuard({
    shouldBlock:
      !!loaded?.sent ||
      (!!loaded &&
        !!shown &&
        changeCount(shown, loaded.draft) +
          questionCount(shown, loaded.draft) +
          heldCount(shown, loaded.draft) >
          0),
    dialog: {
      title: t('taproot_access.unsaved_title'),
      message: t('taproot_access.unsaved_message'),
      confirmText: t('taproot_access.unsaved_confirm'),
      cancelText: t('taproot_access.unsaved_cancel'),
      variant: 'danger',
    },
  });

  const staleReason = t('taproot_access.stale', {
    defaultValue:
      'It is not known what is saved now, so nothing more can be saved until the lists were read. Refresh to read them.',
  });

  /** Sends an access section. The answer has to carry the lists it stored, and their version. */
  const put = async (access: NonNullable<TaprootSettingsUpdate['access']>) => {
    const saved = await taprootApi.putSettings({ access });
    const lists = saved?.access;
    if (!isWhole(lists) || !isStored(lists, access)) throw new UnclearAnswer(t);
    return lists;
  };

  /** Reads the lists again right before a write that was decided on what they said. */
  const readAgain = async () => {
    const seq = ++loadSeq.current;
    const data = await readAccess(t).catch((err: unknown) => {
      throw new NotSent(getErrorMessage(err));
    });
    if (seq === loadSeq.current) change((current) => afterRead(current, data));
    return data;
  };

  /** Looks whether devices are still gone, right before they are forgotten in the lists `version`. */
  const checkGone = async (forget: readonly string[], version: string) => {
    const data = await readAgain();
    if (data.tailnetError) {
      throw new NotSent(
        t('taproot_access.errors.forget_unknown', {
          defaultValue:
            'The tailnet cannot be read, so a device to forget may still be on it. Nothing was saved.',
        })
      );
    }
    const gone = new Set(data.devices.filter((d) => !d.onTailnet).map((d) => d.id));
    if (!forget.every((id) => gone.has(id))) {
      throw new NotSent(
        t('taproot_access.errors.forget_back', {
          defaultValue:
            'A device to forget is no longer among the removed ones, so nothing was saved. Check the list and save again.',
        })
      );
    }
    if (data.version !== version) throw new NotSent(outdated);
  };

  const outdated = t('taproot_access.errors.access_changed_decide', {
    defaultValue:
      'Access changed on the server since this page loaded, so nothing was saved. The page now shows the saved lists with your edits on top. Check them and save again.',
  });
  const save = async () => {
    // What is saved is what is unsaved now, over the lists as they are now. It is sent like that or
    // not at all, and an edit made from here on waits for the next save.
    const pressed = latest.current;
    if (!pressed || pressed.sent || pressed.stale) return;
    const result = accessUpdate(pressed.data, pressed.draft, me);
    if (!result.ok) {
      setSaveError(t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    change(() => duringSave(pressed));
    setSaveError('');
    loadSeq.current++;
    const fail = (message: string) => {
      setSaveError(message);
      if (left.current) showNotification(message, 'error');
    };
    try {
      const { forget } = pressed.draft;
      if (forget.length > 0) {
        await checkGone(forget, pressed.data.version);
        // An Allow beside it may have ended without a clear answer.
        if (latest.current?.stale) throw new NotSent(staleReason);
        loadSeq.current++;
      }
      const saved = await put(result.update);
      change((current) => current && afterSave(current, saved, result.update.version));
      showNotification(t('taproot_access.saved'), 'success');
      await load();
    } catch (err: unknown) {
      const failure = saveFailure(err);
      change((current) => current && afterFailedSave(current, failure));
      if (failure !== 'refused') await reload();
      fail(failure === 'outdated' ? outdated : getErrorMessage(err));
    }
  };

  /** Says why a request was not answered: it changed, or somebody else answered it, and how. */
  const askedChanged = ({ request, device }: AskedRequest): string => {
    const lists = latest.current?.data;
    if (!lists || openRequest(lists, request.nodeId)) {
      return t('taproot_access.request_changed', {
        defaultValue:
          'This request or its device changed after the page showed it, so nothing was done. Check it and decide again.',
      });
    }
    const now = lists.devices.find(({ id }) => id === request.nodeId);
    const has = (['proxy', 'admin'] as const).filter((key) => now?.[key]);
    const name = requestName({ request, device: now ?? device }, t);
    // Without a permission it did not have before, it was turned down.
    return has.some((key) => !device?.[key])
      ? t('taproot_access.request_allowed', {
          defaultValue:
            'Somebody else already allowed {{name}}, which has {{permissions}} now. You changed nothing.',
          name,
          permissions: has.map((key) => t(`taproot_access.${key}`)).join(', '),
        })
      : t('taproot_access.request_denied', {
          defaultValue: 'Somebody else already denied {{name}}. You changed nothing.',
          name,
        });
  };

  /** Saves one request's grant; returns what to show in its form when that failed. */
  const allow = async (asked: AskedRequest, form: AllowForm): Promise<AllowFailure | null> => {
    const { nodeId } = asked.request;
    const update = (data: AccessDevices) => {
      const result = allowUpdate(data, asked.request, form);
      if (result.ok) return result.update;
      throw new NotSent(
        t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' })
      );
    };
    const outcome = await runAllow({
      save: async () => {
        if (latest.current) update(latest.current.data);
        const data = await readAgain();
        if (!stillStands(data, asked)) throw new AskedChanged();
        loadSeq.current++;
        // With the version, the server refuses when something changed after that read.
        const { devices } = await put({ version: data.version, ...update(data) });
        const grant = devices.find(({ id }) => id === nodeId);
        if (grant?.proxy !== form.proxy || grant.admin !== form.admin) throw new UnclearAnswer(t);
      },
      close: async () => {
        const answer = await taprootApi.allowRequest(nodeId);
        if (answer?.allowed !== true) throw new UnclearAnswer(t);
      },
      reload: () => reload().then(() => undefined),
    });
    switch (outcome.kind) {
      case 'save_failed': {
        const { error } = outcome;
        const failure = saveFailure(error);
        if (failure !== 'refused') {
          change((current) => current && { ...current, stale: true });
          await reload();
        }
        const changed = failure === 'outdated' || error instanceof AskedChanged;
        const message = changed ? askedChanged(asked) : getErrorMessage(error);
        const now = latest.current && openRequest(latest.current.data, nodeId);
        // The form goes with its request, or went with the page.
        if (!now || left.current) showNotification(message, 'error');
        return { message, now };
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

  const deny = async (asked: AskedRequest) => {
    try {
      if (!stillStands(await readAgain(), asked)) throw new AskedChanged();
      loadSeq.current++;
      const answer = await taprootApi.dismissRequest(asked.request.nodeId);
      if (answer?.dismissed !== true) throw new UnclearAnswer(t);
      showNotification(t('taproot_access.denied'), 'success');
      await reload();
    } catch (err: unknown) {
      // Somebody else closed it first, so the page is out of date.
      const closed = err instanceof TaprootApiError && err.code === 'not_found';
      if (closed || saveFailure(err) !== 'refused') await reload();
      const changed = closed || err instanceof AskedChanged;
      showNotification(changed ? askedChanged(asked) : getErrorMessage(err), 'error');
    }
  };

  const loading = !data && !loadError;

  return (
    <Page
      {...frame}
      heading={t('taproot_access.title')}
      headerEnd={data ? <DeviceSearch query={query} onChange={setQuery} /> : undefined}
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
      {loaded && shown && (
        <AccessView
          data={shown}
          me={me}
          draft={loaded.draft}
          setDraft={setDraft}
          query={query}
          now={now}
          saving={loaded.sent !== null}
          blocked={loaded.stale ? staleReason : undefined}
          sending={sending}
          saveError={saveError}
          onSave={() => void save()}
          onReset={() => {
            setDraft(draftFrom);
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

/** The page's search, which gives way to its masked text while emails are hidden. */
function DeviceSearch({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  const { t } = useTranslation();
  const field = useMaskableField(query);
  const input = useRef<HTMLInputElement>(null);
  const label = t('taproot_access.search_label');
  const { masked, autoFocus } = field;
  useEffect(() => {
    if (!masked && autoFocus) input.current?.focus();
  }, [masked, autoFocus]);
  if (masked) {
    return (
      <MaskedValueChip
        value={query}
        label={label}
        onClear={field.clearToInput(() => onChange(''))}
      />
    );
  }
  return (
    <div {...field.fieldProps}>
      <SearchField
        ref={input}
        value={query}
        onChange={onChange}
        label={label}
        placeholder={t('taproot_access.search_placeholder')}
      />
    </div>
  );
}

/**
 * A field that may hold an email. While emails are hidden it shows it masked and cannot be edited,
 * except while it is being typed.
 */
function MaskedTextField({
  value,
  onValueChange,
  onBlur,
  readOnly = false,
  'aria-describedby': describedBy,
  ...props
}: Omit<TextFieldProps, 'value' | 'onValueChange'> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const hintId = useId();
  const [typing, setTyping] = useState(false);
  const hidden = useHidesValue(value) && !typing;
  return (
    <>
      <TextField
        {...props}
        value={hidden ? mask(value) : value}
        readOnly={hidden || readOnly}
        aria-describedby={hidden ? hintId : describedBy}
        onValueChange={(next) => {
          if (hidden) return;
          setTyping(true);
          onValueChange(next);
        }}
        onBlur={(event) => {
          setTyping(false);
          onBlur?.(event);
        }}
      />
      {hidden && (
        <span id={hintId} className={styles.note}>
          {t('common.email_hidden_field')}
        </span>
      )}
    </>
  );
}

/** Why Allow did not go through, and the request as it is now: null when it is gone. */
export interface AllowFailure {
  message: string;
  now: AskedRequest | null;
}

export interface AccessViewProps {
  data: AccessDevices;
  me: TaprootMe | null;
  draft: AccessDraft;
  setDraft: SetDraft;
  query: string;
  now: number;
  saving: boolean;
  /** How many changes a running save took. They are in `data` already, and not in the draft. */
  sending?: number;
  /** Why nothing can be saved now. */
  blocked?: string;
  saveError: string;
  onSave: () => void;
  onReset: () => void;
  onAllow: (asked: AskedRequest, form: AllowForm) => Promise<AllowFailure | null>;
  onDeny: (asked: AskedRequest) => Promise<void>;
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
      /** Edits that wait for a decision. */
      questions: EditField[];
      edits: DeviceEdits;
      own: boolean;
      fresh: boolean;
      locks: { proxy: SwitchLock; admin: SwitchLock };
    }
  | { kind: 'gone'; key: string; device: AccessDevice; forgetting: boolean; note: string }
  | ({ kind: 'address'; key: string } & DraftAddress);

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
  sending = 0,
  blocked,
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
  const changes = changeCount(data, draft) + sending;
  const questions = questionCount(data, draft);
  const held = heldCount(data, draft);
  const searching = query.trim() !== '';
  // A device that lost its access is folded away, and what waits for a decision has to be seen.
  const showFolded =
    unfolded || searching || layout.folded.some((d) => openQuestions(d, draft).length > 0);
  const nothingMatches =
    searching && layout.sections.length === 0 && layout.folded.length === 0 && !layout.removed;
  const noMatch = nothingMatches ? mask(t('taproot_access.no_match', { query: query.trim() })) : '';
  const columns = useAccessColumns(setDraft, data.addresses);

  const deviceRow = (device: AccessDevice): AccessRow => ({
    kind: 'device',
    key: device.id,
    device,
    permissions: draftPermissions(device, draft),
    label: draftLabel(device, draft),
    renames: canRename(device, draft),
    questions: openQuestions(device, draft),
    edits: draft.devices[device.id] ?? {},
    own: device.id === ownDeviceId(me),
    fresh: isNew(device, now),
    locks: { proxy: proxyLock(device), admin: adminLock(device, me) },
  });
  const goneNote = (device: AccessDevice, forgetting: boolean): string => {
    if (forgetting) return t('taproot_access.will_forget');
    const { proxy, admin } = draft.devices[device.id] ?? {};
    const loses = [proxy && t('taproot_access.proxy'), admin && t('taproot_access.admin')];
    if (proxy || admin) {
      return t('taproot_access.gone_loses', {
        defaultValue: 'Loses {{permissions}} when you save',
        permissions: loses.filter(Boolean).join(', '),
      });
    }
    return device.missingSince
      ? t('taproot_access.gone_since', { when: relativeTime(device.missingSince, now) })
      : t('taproot_access.gone_unknown');
  };
  const goneRow = (device: AccessDevice): AccessRow => {
    const forgetting = draft.forget.includes(device.id);
    return {
      kind: 'gone',
      key: device.id,
      device,
      forgetting,
      note: goneNote(device, forgetting),
    };
  };
  const listed = draftAddresses(data.addresses, draft);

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
      rows: listed
        .filter(({ address }) => matchesQuery(`${address.cidr} ${address.note}`, query))
        .map((entry) => ({
          kind: 'address' as const,
          key: `address:${entry.address.cidr}`,
          ...entry,
        })),
      footer: (
        <AddAddress
          listed={listed}
          onAdd={(address) => setDraft((d) => setAddress(d, data.addresses, address, true))}
        />
      ),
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
          {held > 0 &&
            ` ${t('taproot_access.held', {
              defaultValue_one: '1 of your changes waits until it can be read.',
              defaultValue_other: '{{count}} of your changes wait until it can be read.',
              count: held,
            })}`}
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
                disabled={!data.enabled || blocked !== undefined}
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
      {questions > 0 && (
        <Callout tone="warning" announce="soon">
          {t('taproot_access.questions', {
            defaultValue_one:
              '1 of your changes waits for you, because the device changed on the server after you made it. Decide in its row. Saving leaves it out until then.',
            defaultValue_other:
              '{{count}} of your changes wait for you, because the devices changed on the server after you made them. Decide in their rows. Saving leaves them out until then.',
            count: questions,
          })}
        </Callout>
      )}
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
        disabledReason={data.enabled ? blocked : t('taproot_access.disabled')}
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

/** What a request calls its device. */
const requestName = ({ request, device }: AskedRequest, t: Translate) =>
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
  );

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
  const shown: AskedRequest = { request, device };
  // What the form was opened on, which its answer is about.
  const [asked, setAsked] = useState(shown);
  const [pending, setPending] = useState<'allow' | 'deny' | null>(null);
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLSpanElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const editing = form !== null;
  useFocusOnArrival(nameRef, focused);
  useEffect(() => {
    if (editing) fieldRef.current?.focus();
  }, [editing]);
  const name = mask(requestName(shown, t));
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
    const failure = await onAllow(asked, form);
    setPending(null);
    if (!failure) return;
    setError(failure.message);
    const { now } = failure;
    if (!now || sameQuestion(asked, now)) return;
    // The device has something else now, and so does the form, except for a name that was typed.
    const typed = form.name !== allowDefaults(asked.request, asked.device).name;
    setAsked(now);
    setForm({
      ...allowDefaults(now.request, now.device),
      ...(typed ? { name: form.name } : {}),
    });
  };
  const deny = async () => {
    setPending('deny');
    await onDeny(shown);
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
            <span key={fact}>{mask(fact)}</span>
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
              onClick={() => {
                setAsked(shown);
                setForm(allowDefaults(request, device));
              }}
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
              <MaskedTextField
                ref={fieldRef}
                size="sm"
                value={form.name}
                onValueChange={(value) => setForm({ ...form, name: value })}
                aria-label={t('taproot_access.name_label')}
                placeholder={t('taproot_access.name_label')}
                autoComplete="off"
                readOnly={pending !== null}
                maxLength={64}
              />
            </span>
            <Switch
              size="sm"
              checked={form.proxy}
              busy={pending === 'allow'}
              onChange={(proxy) => setForm({ ...form, proxy })}
              label={t('taproot_access.proxy')}
            />
            <Switch
              size="sm"
              checked={form.admin}
              busy={pending === 'allow'}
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
              disabled={pending !== null}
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

/**
 * A locked switch: a word under it, for which there is room, and the reason in full as its
 * description, for whoever does not see the sentence under the device's name.
 */
const lockedBy = (lock: SwitchLock, t: Translate) =>
  lock && {
    lockedReason: t(`taproot_access.${LOCK_NOTES[lock]}`),
    description: <span className="visually-hidden">{t(`taproot_access.lock_reason.${lock}`)}</span>,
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
  const title = mask(nameTitle({ ...device, label }));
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
      onRename={(next) => setDraft((d) => setLabel(d, device, next))}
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
      {...lockedBy(lock, t)}
      onChange={(value) => setDraft((d) => setPermission(d, device, permission, value))}
    />
  );
}

/** An edit that is not sent, because the device changed on the server after it was made. */
function DeviceQuestion({
  row,
  field,
  setDraft,
}: {
  row: DeviceRow;
  field: EditField;
  setDraft: SetDraft;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { device, edits } = row;
  const name = mask(nameText(deviceName({ ...device, label: row.label }), t));
  const answer = (apply: boolean) => () => setDraft((d) => decide(d, device, field, apply));
  if (field === 'label') {
    const mine = mask(edits.label?.to || device.name || device.id);
    const now = mask(device.label || device.name || device.id);
    return (
      <Question
        text={t('taproot_access.label_changed', {
          defaultValue: 'Somebody else renamed it to “{{now}}” after you typed “{{mine}}”.',
          now,
          mine,
        })}
        yes={t('taproot_access.label_apply', { defaultValue: 'Rename to “{{mine}}”', mine })}
        no={t('taproot_access.label_drop', { defaultValue: 'Keep “{{now}}”', now })}
        name={name}
        onYes={answer(true)}
        onNo={answer(false)}
      />
    );
  }
  const permission = t(`taproot_access.${field}`);
  const other = field === 'proxy' ? 'admin' : 'proxy';
  const values = { permission, other: t(`taproot_access.${other}`) };
  const edit = edits[field];
  const others = edit && edit.seen[other] !== device[other];
  const text =
    edit?.asks === 'unclear'
      ? t('taproot_access.grant_unsure', {
          defaultValue: 'The last save had no clear answer. {{permission}} is off now.',
          ...values,
        })
      : !others
        ? t('taproot_access.turned_off_too', {
            defaultValue: 'Somebody else turned off {{permission}} meanwhile. It is still off.',
            ...values,
          })
        : t(device[other] ? 'taproot_access.other_turned_on' : 'taproot_access.other_turned_off', {
            defaultValue: device[other]
              ? 'Somebody else turned on {{other}} after you turned on {{permission}}. {{permission}} is still off.'
              : 'Somebody else turned off {{other}} after you turned on {{permission}}. {{permission}} is still off.',
            ...values,
          });
  return (
    <Question
      text={text}
      yes={t('taproot_access.grant_apply', {
        defaultValue: 'Turn on {{permission}}',
        ...values,
      })}
      no={t('taproot_access.grant_drop', { defaultValue: 'Leave it off' })}
      name={name}
      about={t(`taproot_access.${field}_label`, { name })}
      onYes={answer(true)}
      onNo={answer(false)}
    />
  );
}

function AddressQuestion({
  address,
  toggle,
}: {
  address: AddressGrant;
  toggle: (address: AddressGrant, on: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Question
      text={t('taproot_access.address_unsure', {
        defaultValue:
          'Something changed while this address was being saved. It is not on the list now.',
      })}
      yes={t('taproot_access.address_apply', { defaultValue: 'Add it again' })}
      no={t('taproot_access.address_drop', { defaultValue: 'Leave it out' })}
      name={address.cidr}
      onYes={() => toggle(address, true)}
      onNo={() => toggle(address, false)}
    />
  );
}

function Question({
  text,
  yes,
  no,
  name,
  about = name,
  onYes,
  onNo,
}: {
  text: string;
  yes: string;
  no: string;
  /** Tells the buttons of different rows apart. */
  name: string;
  /** Tells the two questions of one row apart, where `no` does not. */
  about?: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <span className={styles.question}>
      <span className={styles.questionText}>{text}</span>
      <Button size="sm" aria-label={`${yes}: ${name}`} onClick={onYes}>
        {yes}
      </Button>
      <Button size="sm" variant="ghost" aria-label={`${no}: ${about}`} onClick={onNo}>
        {no}
      </Button>
    </span>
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
      onClick={() => setDraft((d) => setForget(d, device.id, !forgetting))}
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
      setDraft((d) => setAddress(d, saved, address, on));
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
                <span className={styles.note}>{row.note}</span>
                <ForgetButton device={row.device} forgetting={row.forgetting} setDraft={setDraft} />
              </span>
            );
          }
          return (
            <span className={styles.name}>
              {row.address.cidr}
              {row.address.note && <span className={styles.note}>{mask(row.address.note)}</span>}
            </span>
          );
        },
        under: (row) => {
          const why = reasons(row);
          if (row.kind === 'address' && row.asks) {
            return <AddressQuestion address={row.address} toggle={toggle} />;
          }
          if (row.kind !== 'device' || row.questions.length === 0) return why || null;
          return (
            <>
              {why}
              {row.questions.map((field) => (
                <DeviceQuestion key={field} row={row} field={field} setDraft={setDraft} />
              ))}
            </>
          );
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
              {...lockedBy('address_never', t)}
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
        <MaskedTextField
          ref={field}
          size="sm"
          value={value}
          onValueChange={(next) => {
            setValue(next);
            setError('');
          }}
          onKeyDown={onKeyDown}
          onBlur={() => commit(false)}
          placeholder={mask(tailscaleName)}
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
  listed,
  onAdd,
}: {
  listed: DraftAddress[];
  onAdd: (address: AddressGrant) => void;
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
    const result = newAddress(cidr, note, listed);
    if (!result.ok) {
      setError(t(`taproot_access.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    onAdd(result.update);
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
        <MaskedTextField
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
