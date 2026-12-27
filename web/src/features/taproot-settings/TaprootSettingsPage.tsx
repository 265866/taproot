import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  Callout,
  Card,
  CodeText,
  FieldGroup,
  FormField,
  KeyValue,
  KeyValueRow,
  Page,
  SegmentedControl,
  Skeleton,
  Switch,
  TextField,
} from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { readSettingsSection } from '@/router/deepLinks';
import {
  REFRESH_CANCELLED,
  REFRESH_OK,
  refreshFailed,
  useHeaderRefresh,
} from '@/hooks/useHeaderRefresh';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { NextBackup } from '@/features/taproot-backups/NextBackup';
import { serverZoneLabel, type ServerZone } from '@/features/taproot-backups/model/schedule';
import {
  taprootApi,
  type TaprootMe,
  type TaprootSettings,
  type TaprootSettingsUpdate,
} from '@/services/api/taproot';
import { useConfigStore, useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { createLoadSequence } from '@/utils/loadSequence';
import { formatBytes } from '@/features/taproot-logs/model/format';
import {
  backupsForm,
  backupsUpdate,
  changedByOthers,
  changes,
  formatSize,
  ingestUpdate,
  keepsForever,
  onlyChanges,
  retentionForm,
  retentionUpdate,
  saveRetention,
  type BackupsForm,
  type RetentionUpdate,
  type Recording,
  type RetentionForm,
  type Validation,
} from './model/settingsForm';
import { ChangedMeanwhile, UnclearAnswer, isAsShown, isSettings } from './answers';
import { SectionCard } from './SectionCard';
import { UnsavedSections, useDraft, useUnsavedSection, type Draft } from './useDraft';
import { useLeftPage } from './useLeftPage';
import { saveRecording } from './recording';
import { AlertsSection } from './AlertsSection';
import styles from './TaprootSettingsPage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

type Translate = ReturnType<typeof useTranslation>['t'];
type Save = (update: TaprootSettingsUpdate) => Promise<void>;

export function TaprootSettingsPage() {
  const { t } = useTranslation();
  const frame = usePageFrame();
  const [searchParams] = useSearchParams();
  const [settings, setSettings] = useState<TaprootSettings | null>(null);
  // The settings as of now, for a save that first looks at the server.
  const latest = useRef(settings);
  const change = useCallback((next: TaprootSettings | null) => {
    latest.current = next;
    setSettings(next);
  }, []);
  const [me, setMe] = useState<TaprootMe | null>(null);
  const [error, setError] = useState('');
  const [diskBytes, setDiskBytes] = useState<number | null>(null);
  // The store keeps its login-time config when a fetch fails, so a failed read is tracked here
  // rather than trusting a possibly stale value.
  const [configRead, setConfigRead] = useState(false);
  const config = useConfigStore((state) => state.config);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const recording: Recording = configRead && config ? (config.requestLog ?? false) : null;
  const [loads] = useState(createLoadSequence);

  const load = useCallback(async () => {
    const isCurrent = loads.start();
    try {
      // config.yaml and the stats only add to the request-logs card, so their failures are
      // shown there rather than failing the page.
      const [next, who, stats, read] = await Promise.all([
        taprootApi.settings(),
        taprootApi.me(),
        taprootApi.requestLogStats().catch(() => null),
        fetchConfig(true).then(
          () => true,
          () => false
        ),
      ]);
      if (!isCurrent()) return REFRESH_CANCELLED;
      if (!isSettings(next)) {
        throw new Error(
          t('common.answer_unreadable', { defaultValue: 'The answer could not be read.' })
        );
      }
      change(next);
      setMe(who);
      setDiskBytes(stats?.bytesOnDisk ?? null);
      setConfigRead(read);
      setError('');
      return REFRESH_OK;
    } catch (err: unknown) {
      if (!isCurrent()) return REFRESH_CANCELLED;
      setError(getErrorMessage(err));
      return refreshFailed(err);
    }
  }, [change, fetchConfig, loads, t]);
  useEffect(() => {
    void load();
  }, [load]);
  useHeaderRefresh(load);

  /** Takes only the parts that were written: an older answer says nothing about the others. */
  const applySettings = useCallback(
    (saved: TaprootSettings, update: TaprootSettingsUpdate) => {
      if (!latest.current) return;
      const parts = Object.keys(update) as (keyof TaprootSettingsUpdate)[];
      change({
        ...latest.current,
        ...Object.fromEntries(parts.map((part) => [part, saved[part]])),
      });
    },
    [change]
  );

  const putSettings = useCallback(
    async (update: TaprootSettingsUpdate) => {
      loads.invalidate();
      const now = await taprootApi.settings();
      if (!isSettings(now)) {
        throw new Error(
          t('common.answer_unreadable', { defaultValue: 'The answer could not be read.' })
        );
      }
      if (latest.current && !isAsShown(now, latest.current, update)) {
        applySettings(now, update);
        throw new ChangedMeanwhile(t);
      }
      let saved: TaprootSettings;
      try {
        saved = await taprootApi.putSettings(update);
      } finally {
        // A read that began while this ran may hold the state from before it.
        loads.invalidate();
      }
      if (!isSettings(saved)) {
        void load();
        throw new UnclearAnswer(t);
      }
      return saved;
    },
    [applySettings, load, loads, t]
  );
  const save: Save = useCallback(
    async (update) => {
      applySettings(await putSettings(update), update);
    },
    [applySettings, putSettings]
  );

  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});
  const reportUnsaved = useCallback(
    (id: string, dirty: boolean) =>
      setUnsaved((now) => ((now[id] ?? false) === dirty ? now : { ...now, [id]: dirty })),
    []
  );
  useUnsavedChangesGuard({
    shouldBlock: Object.values(unsaved).some(Boolean),
    dialog: {
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
    },
  });

  return (
    <Page {...frame} heading={t('taproot_settings.title')} meta={t('taproot_settings.description')}>
      {error && (
        <Callout tone="danger">{t('taproot_settings.load_failed', { message: error })}</Callout>
      )}
      {!settings && !error && (
        <>
          <span className="visually-hidden" role="status">
            {t('taproot_settings.loading')}
          </span>
          <div className={styles.sections} aria-hidden="true">
            {[9, 6, 5, 5].map((lines, index) => (
              <Card key={index} as="div">
                <Skeleton lines={lines} />
              </Card>
            ))}
          </div>
        </>
      )}
      {settings && (
        <UnsavedSections.Provider value={reportUnsaved}>
          <div className={styles.sections}>
            <RetentionSection
              settings={settings.requestLogs}
              recording={recording}
              diskBytes={diskBytes}
              putSettings={putSettings}
              applySettings={applySettings}
              saveRecording={saveRecording}
            />
            <BackupsSection settings={settings.backups} zone={settings.info} save={save} />
            <IngestSection settings={settings.ingest} save={save} />
            {settings.alerts && (
              <AlertsSection
                settings={settings.alerts}
                save={save}
                focused={readSettingsSection(searchParams) === 'alerts'}
              />
            )}
            <AboutSection settings={settings} me={me} />
          </div>
        </UnsavedSections.Provider>
      )}
    </Page>
  );
}

/**
 * A card with its own Save and Reset. Saving validates first, then sends only the changed fields of
 * this section, so a mistake in one section never blocks another.
 */
function SectionForm<Form extends object, Update extends object>({
  id,
  title,
  description,
  draft,
  form = draft.form,
  saved,
  update,
  describe,
  save,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  draft: Draft<Form>;
  /** The draft as it can be saved now, when that is not the draft itself. */
  form?: Form;
  saved: Form;
  update: (form: Form) => Validation<Update>;
  /** Names a field with its saved value. */
  describe: { [Field in keyof Update]-?: (value: Update[Field]) => string };
  save: (changes: Partial<Update>) => Promise<void>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = useLeftPage();
  const dirty = changes(form, saved, update);
  useUnsavedSection(id, dirty);
  const theirs = busy ? [] : changedByOthers(form, draft.base, saved, update);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || busy) return;
    const result = update(form);
    if (!result.ok) {
      setError(t(`taproot_settings.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    setBusy(true);
    setError('');
    draft.begin();
    try {
      await save(onlyChanges(result.update, update(saved)));
      draft.settle();
      showNotification(t('taproot_settings.saved', { section: title }), 'success');
    } catch (err: unknown) {
      draft.fail();
      const message = getErrorMessage(err);
      setError(message);
      if (left.current) showNotification(`${title}: ${message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      title={title}
      description={description}
      error={error}
      saving={busy}
      blocked={{ reset: !dirty || busy, save: !dirty }}
      onReset={() => {
        setError('');
        draft.reset();
      }}
      onSubmit={(event) => void submit(event)}
    >
      {children}
      {theirs.length > 0 && (
        <Callout tone="warning" announce="soon">
          {t('taproot_settings.changed_by_others', {
            defaultValue:
              'Somebody else changed this after you edited it. Saving replaces what they saved: {{values}}.',
            values: theirs.map(([field, value]) => describe[field](value)).join('; '),
          })}
        </Callout>
      )}
    </SectionCard>
  );
}

const onOff = (value: boolean, t: Translate) =>
  value
    ? t('taproot_settings.on', { defaultValue: 'on' })
    : t('taproot_settings.off', { defaultValue: 'off' });

type RetentionFields = RetentionUpdate['requestLogs'] & { recording: Recording };

/** Both files the card writes, as one list of fields. */
const retentionFields = (form: RetentionForm): Validation<RetentionFields> => {
  const result = retentionUpdate(form);
  return result.ok
    ? { ok: true, update: { ...result.update.requestLogs, recording: result.update.recording } }
    : result;
};
const RETENTION_GROUPS: (keyof RetentionForm)[][] = [
  ['daysLimited', 'days'],
  ['sizeLimited', 'size', 'savedBytes'],
];

export function RetentionSection({
  settings,
  recording,
  diskBytes,
  putSettings,
  applySettings,
  saveRecording,
}: {
  settings: TaprootSettings['requestLogs'];
  recording: Recording;
  /** The request-log store's current size, or null when the stats could not be read. */
  diskBytes: number | null;
  putSettings: (update: TaprootSettingsUpdate) => Promise<TaprootSettings>;
  applySettings: (settings: TaprootSettings, update: TaprootSettingsUpdate) => void;
  saveRecording: (enabled: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const saved = retentionForm(settings, recording);
  const draft = useDraft<RetentionForm>(saved, RETENTION_GROUPS);
  // An unknown switch is left alone, also when it was moved before config.yaml became unreadable.
  const form = recording === null ? { ...draft.form, recording } : draft.form;
  const { set } = draft;

  return (
    <SectionForm
      id="retention"
      title={t('taproot_settings.retention.title')}
      description={t('taproot_settings.retention.description')}
      draft={draft}
      form={form}
      saved={saved}
      update={retentionFields}
      describe={{
        recording: (value) =>
          `${t('taproot_settings.retention.record')}: ${onOff(value ?? false, t)}`,
        maxDays: (value = 0) =>
          `${t('taproot_settings.retention.age_legend')}: ${
            value > 0
              ? `${value} ${t('taproot_settings.retention.days_unit')}`
              : t('taproot_settings.retention.keep_forever')
          }`,
        maxBytes: (value = 0) =>
          `${t('taproot_settings.retention.size_legend')}: ${
            value > 0 ? formatSize(value) : t('taproot_settings.retention.keep_forever')
          }`,
        excludePaths: (value = []) =>
          `${t('taproot_settings.retention.exclude_label')}: ${value.join(', ') || '—'}`,
        keepUnrouted404: (value = false) =>
          `${t('taproot_settings.retention.keep_404')}: ${onOff(value, t)}`,
      }}
      save={({ recording: enabled = null, ...requestLogs }) => {
        const limits = Object.keys(requestLogs).length > 0;
        return saveRetention({ requestLogs, recording: enabled }, recording, {
          requestLogs: (update) => putSettings({ requestLogs: update }),
          recording: (next) =>
            saveRecording(next).catch((err: unknown) => {
              throw limits
                ? new Error(
                    t('taproot_settings.retention.record_failed', {
                      message: getErrorMessage(err),
                    })
                  )
                : err;
            }),
          apply: (answer) => applySettings(answer, { requestLogs }),
        });
      }}
    >
      <Switch
        size="sm"
        checked={form.recording ?? false}
        onChange={(value) => set({ recording: value })}
        label={t('taproot_settings.retention.record')}
        description={form.recording ? t('taproot_settings.retention.record_hint') : undefined}
        lockedReason={
          form.recording === null ? t('taproot_settings.retention.record_unknown') : undefined
        }
      />
      {form.recording === false && (
        <Callout tone="warning">{t('taproot_settings.retention.record_off')}</Callout>
      )}
      <div className={styles.limits} data-dimmed={form.recording === false ? '' : undefined}>
        <LimitChoice
          legend={t('taproot_settings.retention.age_legend')}
          limited={form.daysLimited}
          onChange={(daysLimited) => set({ daysLimited })}
          limitLabel={t('taproot_settings.retention.delete_after')}
          fieldLabel={t('taproot_settings.retention.days_label')}
          value={form.days}
          onValueChange={(days) => set({ days })}
          unit={t('taproot_settings.retention.days_unit')}
          numeric
        />
        <LimitChoice
          legend={t('taproot_settings.retention.size_legend')}
          limited={form.sizeLimited}
          onChange={(sizeLimited) => set({ sizeLimited })}
          limitLabel={t('taproot_settings.retention.cap_at')}
          fieldLabel={t('taproot_settings.retention.size_label')}
          value={form.size}
          onValueChange={(size) => set({ size })}
        />
        {!keepsForever(form) && (
          <p className={styles.hint}>{t('taproot_settings.retention.limits_hint')}</p>
        )}
      </div>
      {keepsForever(saved) && (
        <p>
          {t('taproot_settings.retention.keeps_all')}
          {diskBytes !== null &&
            ` ${t('taproot_settings.retention.disk_use', { size: formatBytes(diskBytes) })}`}
        </p>
      )}
      <FormField
        label={t('taproot_settings.retention.exclude_label')}
        hint={t('taproot_settings.retention.exclude_hint')}
      >
        {(control) => (
          <textarea
            {...control}
            className={styles.textarea}
            rows={3}
            value={form.excludePaths}
            onChange={(event) => set({ excludePaths: event.target.value })}
            placeholder={'HEAD /api/hello\n/v1/models'}
            spellCheck={false}
          />
        )}
      </FormField>
      <Switch
        size="sm"
        checked={form.keepUnrouted404}
        onChange={(value) => set({ keepUnrouted404: value })}
        label={t('taproot_settings.retention.keep_404')}
      />
    </SectionForm>
  );
}

/** "Keep forever" or a limit, with the limit's own field after the choice. */
function LimitChoice({
  legend,
  limited,
  onChange,
  limitLabel,
  fieldLabel,
  value,
  onValueChange,
  unit,
  numeric = false,
}: {
  legend: string;
  limited: boolean;
  onChange: (limited: boolean) => void;
  limitLabel: string;
  fieldLabel: string;
  value: string;
  onValueChange: (value: string) => void;
  unit?: string;
  numeric?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <FieldGroup legend={legend} direction="row">
      <SegmentedControl
        size="sm"
        label={legend}
        value={limited ? 'limit' : 'forever'}
        onChange={(choice) => onChange(choice === 'limit')}
        options={[
          { value: 'forever', label: t('taproot_settings.retention.keep_forever') },
          { value: 'limit', label: limitLabel },
        ]}
      />
      <TextField
        size="sm"
        className={styles.short}
        aria-label={fieldLabel}
        inputMode={numeric ? 'numeric' : undefined}
        value={value}
        onValueChange={onValueChange}
        disabled={!limited}
        suffix={unit}
        spellCheck={false}
      />
    </FieldGroup>
  );
}

const BACKUPS_GROUPS: (keyof BackupsForm)[][] = [['scheduled', 'dailyAt']];

export function BackupsSection({
  settings,
  zone,
  save,
}: {
  settings: TaprootSettings['backups'];
  zone: ServerZone;
  save: Save;
}) {
  const { t } = useTranslation();
  const ids = { time: useId(), keep: useId() };
  const saved = backupsForm(settings);
  const draft = useDraft<BackupsForm>(saved, BACKUPS_GROUPS);
  const { form, set } = draft;

  return (
    <SectionForm
      id="backups"
      title={t('taproot_settings.backups.title')}
      description={t('taproot_settings.backups.description')}
      draft={draft}
      saved={saved}
      update={backupsUpdate}
      describe={{
        dailyAt: (value) => `${t('taproot_settings.backups.scheduled')}: ${value}`,
        keep: (value) => `${t('taproot_settings.backups.keep')}: ${value}`,
      }}
      save={(update) => save({ backups: update })}
    >
      <div className={styles.line}>
        <Switch
          size="sm"
          checked={form.scheduled}
          onChange={(scheduled) => set({ scheduled })}
          label={t('taproot_settings.backups.scheduled')}
        />
        <label htmlFor={ids.time}>{t('taproot_settings.backups.at')}</label>
        <TextField
          id={ids.time}
          size="sm"
          type="time"
          className={styles.time}
          value={form.dailyAt}
          onValueChange={(dailyAt) => set({ dailyAt })}
          disabled={!form.scheduled}
        />
        <span>{t('taproot_settings.backups.server_time', { zone: serverZoneLabel(zone) })}</span>
      </div>
      {settings.nextRunAt && <NextBackup nextRunAt={settings.nextRunAt} zone={zone} />}
      <div className={styles.line}>
        <label htmlFor={ids.keep}>{t('taproot_settings.backups.keep')}</label>
        <TextField
          id={ids.keep}
          size="sm"
          className={styles.short}
          inputMode="numeric"
          value={form.keep}
          onValueChange={(keep) => set({ keep })}
        />
        <span>{t('taproot_settings.backups.keep_unit')}</span>
      </div>
      <p className={styles.hint}>{t('taproot_settings.backups.keep_hint')}</p>
    </SectionForm>
  );
}

function IngestSection({ settings, save }: { settings: TaprootSettings['ingest']; save: Save }) {
  const { t } = useTranslation();
  const inputId = useId();
  const saved = { interval: settings.pollInterval };
  const draft = useDraft(saved);
  const { form, set } = draft;

  return (
    <SectionForm
      id="ingest"
      title={t('taproot_settings.ingest.title')}
      description={t('taproot_settings.ingest.description')}
      draft={draft}
      saved={saved}
      update={({ interval }) => ingestUpdate(interval)}
      describe={{ pollInterval: (value) => `${t('taproot_settings.ingest.label')}: ${value}` }}
      save={(update) => save({ ingest: update })}
    >
      <div className={styles.line}>
        <label htmlFor={inputId}>{t('taproot_settings.ingest.label')}</label>
        <TextField
          id={inputId}
          size="sm"
          className={styles.short}
          value={form.interval}
          onValueChange={(interval) => set({ interval })}
          spellCheck={false}
        />
      </div>
      <p className={styles.hint}>{t('taproot_settings.ingest.hint')}</p>
      {settings.restartRequired && (
        <Callout tone="warning" look="line" announce="soon">
          {t('taproot_settings.ingest.restart_required', {
            active: settings.activePollInterval,
            saved: settings.pollInterval,
          })}
        </Callout>
      )}
    </SectionForm>
  );
}

function AboutSection({ settings, me }: { settings: TaprootSettings; me: TaprootMe | null }) {
  const { t } = useTranslation();
  const rows: [string, ReactNode][] = [
    [
      t('taproot_settings.about.you'),
      !me ? (
        '—'
      ) : (
        // An element, because the mask leaves it: Settings shows the viewer their own login.
        <span>
          {me.via === 'tailnet'
            ? t('taproot_settings.about.you_tailnet', {
                name: me.displayName || me.login,
                login: me.login,
                node: me.node,
              })
            : t(`taproot_settings.about.you_${me.via}`, { node: me.node })}
        </span>
      ),
    ],
    [t('taproot_settings.about.server_version'), formatVersion(settings.info)],
    [t('taproot_settings.about.dashboard_version'), __APP_VERSION__ || 'dev'],
    [t('taproot_settings.about.data_dir'), <CodeText key="data">{settings.info.dataDir}</CodeText>],
    [
      t('taproot_settings.about.config_path'),
      <CodeText key="cfg">{settings.info.configPath}</CodeText>,
    ],
  ];
  const title = t('taproot_settings.about.title');
  return (
    <Card headingLevel={2} title={title}>
      <KeyValue label={title}>
        {rows.map(([label, value]) => (
          <KeyValueRow key={label} label={label}>
            {value}
          </KeyValueRow>
        ))}
      </KeyValue>
    </Card>
  );
}

function formatVersion(info: TaprootSettings['info']): string {
  const parts = [info.version];
  if (info.commit && info.commit !== 'none') parts.push(info.commit.slice(0, 12));
  if (info.buildDate && info.buildDate !== 'unknown') parts.push(info.buildDate);
  return parts.join(' · ');
}
