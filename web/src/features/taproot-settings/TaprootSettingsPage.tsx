import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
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
  changes,
  ingestUpdate,
  keepsForever,
  retentionForm,
  retentionUpdate,
  saveRetention,
  type BackupsForm,
  type Recording,
  type RetentionForm,
  type Validation,
} from './model/settingsForm';
import { UnclearAnswer, isSettings } from './answers';
import { SectionCard } from './SectionCard';
import { UnsavedSections, useDraft, useUnsavedSection } from './useDraft';
import { useLeftPage } from './useLeftPage';
import { saveRecording } from './recording';
import { AlertsSection } from './AlertsSection';
import styles from './TaprootSettingsPage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

type Save = (update: TaprootSettingsUpdate) => Promise<void>;

export function TaprootSettingsPage() {
  const { t } = useTranslation();
  const frame = usePageFrame();
  const [searchParams] = useSearchParams();
  const [settings, setSettings] = useState<TaprootSettings | null>(null);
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
      setSettings(next);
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
  }, [fetchConfig, loads, t]);
  useEffect(() => {
    void load();
  }, [load]);
  useHeaderRefresh(load);

  const putSettings = useCallback(
    async (update: TaprootSettingsUpdate) => {
      loads.invalidate();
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
    [load, loads, t]
  );
  const save: Save = useCallback(
    async (update) => {
      setSettings(await putSettings(update));
    },
    [putSettings]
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
              applySettings={setSettings}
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
 * A card with its own Save and Reset. Saving validates first, then sends only this section, so a
 * mistake in one section never blocks another.
 */
function SectionForm<T>({
  id,
  title,
  description,
  dirty,
  validate,
  save,
  onSaved,
  onReset,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  dirty: boolean;
  validate: () => Validation<T>;
  save: (update: T) => Promise<void>;
  /** The save that began with this render's fields is done. */
  onSaved: () => void;
  onReset: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = useLeftPage();
  useUnsavedSection(id, dirty);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || busy) return;
    const result = validate();
    if (!result.ok) {
      setError(t(`taproot_settings.errors.${result.error}`, { detail: result.detail ?? '' }));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await save(result.update);
      onSaved();
      showNotification(t('taproot_settings.saved', { section: title }), 'success');
    } catch (err: unknown) {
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
        onReset();
      }}
      onSubmit={(event) => void submit(event)}
    >
      {children}
    </SectionCard>
  );
}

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
  applySettings: (settings: TaprootSettings) => void;
  saveRecording: (enabled: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const saved = retentionForm(settings, recording);
  const draft = useDraft<RetentionForm>(saved);
  // An unknown switch is left alone, also when it was moved before config.yaml became unreadable.
  const form = recording === null ? { ...draft.form, recording } : draft.form;
  const { set } = draft;

  return (
    <SectionForm
      id="retention"
      title={t('taproot_settings.retention.title')}
      description={t('taproot_settings.retention.description')}
      dirty={changes(form, saved, retentionUpdate)}
      validate={() => retentionUpdate(form)}
      save={(update) =>
        saveRetention(update, recording, {
          requestLogs: (requestLogs) => putSettings({ requestLogs }),
          recording: (enabled) =>
            saveRecording(enabled).catch((err: unknown) => {
              throw new Error(
                t('taproot_settings.retention.record_failed', { message: getErrorMessage(err) })
              );
            }),
          apply: applySettings,
        })
      }
      onSaved={() => draft.settle(form)}
      onReset={draft.reset}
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
  const { form, set, reset, settle } = useDraft<BackupsForm>(saved);

  return (
    <SectionForm
      id="backups"
      title={t('taproot_settings.backups.title')}
      description={t('taproot_settings.backups.description')}
      dirty={changes(form, saved, backupsUpdate)}
      validate={() => backupsUpdate(form)}
      save={(update) => save({ backups: update })}
      onSaved={() => settle(form)}
      onReset={reset}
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
  const saved = settings.pollInterval;
  const { form, set, reset, settle } = useDraft({ interval: saved });

  return (
    <SectionForm
      id="ingest"
      title={t('taproot_settings.ingest.title')}
      description={t('taproot_settings.ingest.description')}
      dirty={changes(form.interval, saved, ingestUpdate)}
      validate={() => ingestUpdate(form.interval)}
      save={(update) => save({ ingest: update })}
      onSaved={() => settle(form)}
      onReset={reset}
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
