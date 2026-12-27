import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Dialog,
  EmptyState,
  FieldGroup,
  IconFilter,
  Page,
  SegmentedControl,
  Tabs,
  TextField,
} from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { REFRESH_STARTED, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useShowEmails } from '@/stores';
import { taprootApi, type UsageGroupBy } from '@/services/api/taproot';
import { useTaprootQuery } from './hooks/useTaprootQuery';
import { GROUP_BYS, USAGE_TABS, useUsageParams, type UsageTab } from './hooks/useUsageParams';
import {
  RANGE_PRESETS,
  type RangePreset,
  chooseBucket,
  dailyBucketZone,
  presetWindow,
  rangeQuery,
  resolveWindow,
  summaryZone,
  toIso,
  toLocalDateInput,
} from './logic/range';
import { NONE_GROUP } from './logic/summary';
import { accountName, indexAccounts, providerName } from './logic/accounts';
import { sessionLabel } from './logic/sessions';
import { ChoiceButton } from './components/ChoiceButton';
import { LoadingBar } from './components/LoadingBar';
import { Overview } from './components/Overview';
import type { TimeAxis } from './components/Charts';
import { SessionsView } from './components/SessionsView';
import { RequestsView, type RequestFilters } from './components/RequestsView';
import { DevicesView } from './components/DevicesView';
import { deviceFilterKey } from './logic/devices';
import { PricingEditor } from './components/PricingEditor';
import { QueryError } from './components/QueryError';
import styles from './Usage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

export function TaprootUsagePage() {
  const { t } = useTranslation();
  const frame = usePageFrame();
  const [params, setParams] = useUsageParams();
  const [anchorMs, setAnchorMs] = useState(() => Date.now());
  const [refreshKey, setRefreshKey] = useState(0);
  const showEmails = useShowEmails();
  // `$breakpoint-mobile`: phones choose the view from a menu and the rest from the Options sheet.
  const phone = useMediaQuery('(max-width: 767.98px)');
  const dateIds = { from: useId(), to: useId() };
  const { mask: maskEmails } = useEmailMask();
  const [customDraft, setCustomDraft] = useState(() => ({
    from: params.from || toLocalDateInput(Date.now() - 6 * 86_400_000),
    to: params.to || toLocalDateInput(Date.now()),
  }));

  const { window: validWindow, error: rangeError } = useMemo(
    () => resolveWindow(params.range, params.from, params.to, anchorMs),
    [params.range, params.from, params.to, anchorMs]
  );
  // An invalid range loads nothing (every range query key below is null); this stand-in only
  // keeps the derived values defined.
  const window = validWindow ?? presetWindow('24h', anchorMs);
  const bucket = chooseBucket(window);
  const spanMs = window.toMs - window.fromMs;
  const { key: validRangeKey, selection: rangeSelection } = rangeQuery(
    params.range,
    params.from,
    params.to,
    window,
    refreshKey
  );
  const rangeKey = validWindow ? validRangeKey : null;

  const refresh = useCallback(async () => {
    setAnchorMs(Date.now());
    setRefreshKey((k) => k + 1);
    return REFRESH_STARTED;
  }, []);
  useHeaderRefresh(refresh);

  const accountsQuery = useTaprootQuery(`accounts|${refreshKey}`, () => taprootApi.accounts());
  const accounts = useMemo(() => accountsQuery.data?.accounts ?? [], [accountsQuery.data]);
  const accountIndex = useMemo(() => indexAccounts(accounts), [accounts]);
  const accountOrder = useMemo(() => accounts.map((a) => a.authIndex), [accounts]);
  const accountLabel = useCallback(
    (authIndex: string) => accountName(authIndex, accountIndex, showEmails),
    [accountIndex, showEmails]
  );

  const range = { from: toIso(window.fromMs), to: toIso(window.toMs) };
  // The grouping and axis travel with the data they describe, so a click re-renders only the
  // toolbar until the new data arrives, instead of redrawing old data on a new axis.
  const overview = useTaprootQuery(
    params.tab === 'overview' && rangeKey ? `overview|${params.group}|${rangeKey}` : null,
    async () => {
      const groupBy = params.group;
      const tz = summaryZone(bucket);
      const [summary, byProvider] = await Promise.all([
        taprootApi.usageSummary({ ...range, bucket, groupBy, tz }),
        groupBy === 'provider'
          ? null
          : taprootApi.usageSummary({ ...range, bucket, groupBy: 'provider', tz }),
      ]);
      const dayZone = bucket === '1d' ? dailyBucketZone(summary.buckets) : 'local';
      const axis: TimeAxis = { bucket, spanMs, dayZone };
      return { summary, byProvider: byProvider ?? summary, groupBy, axis };
    },
    `overview|${params.group}|${rangeSelection}`
  );
  const needsModels = params.tab === 'requests' || params.tab === 'pricing';
  // Only the model names are read, so UTC days serve.
  const modelSummary = useTaprootQuery(needsModels && rangeKey ? `models|${rangeKey}` : null, () =>
    taprootApi.usageSummary({ ...range, bucket: '1d', groupBy: 'model' })
  );
  const models = useMemo(() => {
    if (!modelSummary.data) return [];
    const keys = new Set<string>();
    for (const b of modelSummary.data.buckets) {
      for (const k in b.groups) if (k !== NONE_GROUP) keys.add(k);
    }
    return [...keys].sort();
  }, [modelSummary.data]);

  // Device names for the Overview's device grouping and the Requests device filter.
  const needsDevices =
    params.tab === 'requests' || (params.tab === 'overview' && params.group === 'device');
  const deviceList = useTaprootQuery(
    needsDevices && rangeKey ? `device-names|${rangeKey}` : null,
    () => taprootApi.usageDevices({ from: range.from, to: range.to })
  );
  const devices = useMemo(() => deviceList.data?.devices ?? [], [deviceList.data]);
  const deviceLabel = useCallback(
    (key: string, fallbackName?: string) => {
      if (!key || key === NONE_GROUP) return t('taproot_usage.devices.unknown');
      return devices.find((d) => d.deviceId === key)?.name || fallbackName || key;
    },
    [devices, t]
  );

  const shownGroup = overview.data?.groupBy ?? params.group;
  const labelFor = useCallback(
    (key: string) => {
      if (shownGroup === 'device') return deviceLabel(key);
      if (key === NONE_GROUP) return t('taproot_usage.none_group');
      if (shownGroup === 'account') return accountLabel(key);
      if (shownGroup === 'provider') return providerName(key);
      if (shownGroup === 'session') return sessionLabel(maskEmails(key));
      return key;
    },
    [shownGroup, accountLabel, deviceLabel, maskEmails, t]
  );

  const viewRequests = useMemo(() => {
    const filterFor: Partial<Record<UsageGroupBy, keyof RequestFilters>> = {
      account: 'account',
      model: 'model',
      session: 'session',
      device: 'device',
    };
    const field = filterFor[shownGroup];
    if (!field) return undefined;
    return (key: string) =>
      setParams({
        tab: 'requests',
        account: '',
        model: '',
        session: '',
        device: '',
        failed: '',
        [field]: key,
      });
  }, [shownGroup, setParams]);

  useEffect(() => {
    if (params.range === 'custom' && params.from && params.to) {
      setCustomDraft({ from: params.from, to: params.to });
    }
  }, [params.range, params.from, params.to]);

  // A tab opened later shows the range up to now, not up to when the page was opened.
  const selectTab = (tab: UsageTab) => {
    setAnchorMs(Date.now());
    setParams({ tab });
  };

  const selectRange = (preset: RangePreset) => {
    setAnchorMs(Date.now());
    setParams(
      preset === 'custom'
        ? { range: preset, from: customDraft.from, to: customDraft.to }
        : { range: preset, from: '', to: '' }
    );
  };
  const setGroup = useCallback((group: UsageGroupBy) => setParams({ group }), [setParams]);
  const stackBy = useMemo(
    () => ({ value: params.group, onChange: setGroup }),
    [params.group, setGroup]
  );

  const viewSession = useCallback(
    (sessionId: string) =>
      setParams({
        tab: 'requests',
        account: '',
        model: '',
        session: sessionId,
        device: '',
        failed: '',
      }),
    [setParams]
  );
  const viewDevice = useCallback(
    (deviceId: string) =>
      setParams({
        tab: 'requests',
        account: '',
        model: '',
        session: '',
        device: deviceFilterKey(deviceId),
        failed: '',
      }),
    [setParams]
  );

  const showGroup = params.tab === 'overview';
  // On the Overview the note describes the charts on screen, which change only when data lands.
  const shownBucket = (showGroup ? overview.data?.axis.bucket : undefined) ?? bucket;
  const rangeErrorText = rangeError ? t(`taproot_usage.range.error_${rangeError}`) : null;
  const bucketNote = rangeError ? null : (
    <span className={styles.note}>
      {t(
        shownBucket === '1d' && overview.data?.axis.dayZone === 'utc'
          ? 'taproot_usage.range.bucket_1d_utc'
          : `taproot_usage.range.bucket_${shownBucket}`
      )}
    </span>
  );
  const rangeControl = (
    <SegmentedControl<RangePreset>
      size="sm"
      label={t('taproot_usage.range.label')}
      value={params.range}
      onChange={selectRange}
      options={RANGE_PRESETS.map((preset) => ({
        value: preset,
        label: t(`taproot_usage.range.${preset}`),
      }))}
    />
  );
  const customRange =
    params.range === 'custom' ? (
      <form
        className={styles.controls}
        onSubmit={(e) => {
          e.preventDefault();
          setAnchorMs(Date.now());
          setParams({ from: customDraft.from, to: customDraft.to });
        }}
      >
        {(['from', 'to'] as const).map((end) => (
          <span key={end} className={styles.controls}>
            <label htmlFor={dateIds[end]}>{t(`taproot_usage.range.${end}`)}</label>
            <TextField
              id={dateIds[end]}
              size="sm"
              type="date"
              className={styles.dateField}
              value={customDraft[end]}
              max={toLocalDateInput(anchorMs)}
              invalid={rangeError !== null}
              onValueChange={(value) => setCustomDraft((d) => ({ ...d, [end]: value }))}
            />
          </span>
        ))}
        <Button type="submit" size="sm">
          {t('taproot_usage.range.apply')}
        </Button>
        {rangeErrorText ? (
          <span className={styles.error} role="alert">
            {rangeErrorText}
          </span>
        ) : null}
      </form>
    ) : null;
  const optionsSummary = [
    t(`taproot_usage.range.${params.range}`),
    ...(showGroup
      ? [
          t('taproot_usage.group.by', {
            group: t(`taproot_usage.group.${params.group}`).toLowerCase(),
          }),
        ]
      : []),
  ];

  const views = USAGE_TABS.map((tab) => ({ id: tab, label: t(`taproot_usage.tabs.${tab}`) }));
  const view = (
    <>
      {rangeError && params.tab !== 'pricing' ? (
        <EmptyState title={t('taproot_usage.range_invalid')} />
      ) : null}
      {params.tab === 'overview' && !rangeError ? (
        <>
          <QueryError query={overview} />
          {overview.loading ? <LoadingBar /> : null}
          {overview.data ? (
            <div
              className={`${styles.stack} ${overview.current ? '' : styles.stale}`}
              aria-busy={overview.loading}
            >
              <Overview
                summary={overview.data.summary}
                byProvider={overview.data.byProvider}
                groupBy={overview.data.groupBy}
                axis={overview.data.axis}
                accountOrder={accountOrder}
                labelFor={labelFor}
                onViewRequests={viewRequests}
                stackBy={phone ? undefined : stackBy}
              />
            </div>
          ) : null}
        </>
      ) : null}
      {params.tab === 'sessions' && !rangeError ? (
        <SessionsView
          window={window}
          refreshKey={refreshKey}
          accountLabel={accountLabel}
          onViewRequests={viewSession}
        />
      ) : null}
      {params.tab === 'requests' && !rangeError ? (
        <RequestsView
          window={window}
          rangeSelection={rangeSelection}
          refreshKey={refreshKey}
          filters={{
            account: params.account,
            model: params.model,
            session: params.session,
            device: params.device,
            failed: params.failed,
          }}
          onFiltersChange={setParams}
          accounts={accounts}
          models={models}
          devices={devices}
          accountLabel={accountLabel}
          deviceLabel={deviceLabel}
          showEmails={showEmails}
        />
      ) : null}
      {params.tab === 'devices' && !rangeError ? (
        <DevicesView
          window={window}
          rangeSelection={rangeSelection}
          refreshKey={refreshKey}
          showEmails={showEmails}
          onViewRequests={viewDevice}
        />
      ) : null}
      {params.tab === 'pricing' ? <PricingEditor models={models} onSaved={refresh} /> : null}
    </>
  );

  return (
    <Page {...frame} heading={t('taproot_usage.title')} meta={t('taproot_usage.subtitle')}>
      {phone ? (
        <>
          <div className={styles.phoneControls}>
            <ChoiceButton<UsageTab>
              block
              align="start"
              label={t('taproot_usage.tabs.label')}
              heading={t('taproot_usage.tabs.view')}
              value={params.tab}
              onChange={selectTab}
              options={views.map(({ id, label }) => ({ value: id, label }))}
            />
            <OptionsSheet summary={optionsSummary}>
              <FieldGroup legend={t('taproot_usage.range.label')}>
                {rangeControl}
                {customRange}
              </FieldGroup>
              <FieldGroup
                legend={t('taproot_usage.group.sheet_label')}
                hint={t('taproot_usage.group.overview_only')}
              >
                <SegmentedControl<UsageGroupBy>
                  label={t('taproot_usage.group.sheet_label')}
                  value={params.group}
                  onChange={setGroup}
                  options={GROUP_BYS.map((group) => ({
                    value: group,
                    label: t(`taproot_usage.group.${group}`),
                  }))}
                />
              </FieldGroup>
            </OptionsSheet>
          </div>
          {bucketNote}
          <section
            className={styles.stack}
            aria-label={t(`taproot_usage.tabs.${params.tab}`)}
            aria-busy={params.tab === 'overview' && overview.loading}
          >
            {view}
          </section>
        </>
      ) : (
        <Tabs
          label={t('taproot_usage.tabs.label')}
          tabs={views}
          current={params.tab}
          onChange={(tab) => selectTab(tab as UsageTab)}
        >
          <div className={styles.stack} aria-busy={params.tab === 'overview' && overview.loading}>
            <div className={styles.controls}>
              {rangeControl}
              {bucketNote}
              {customRange}
            </div>
            {view}
          </div>
        </Tabs>
      )}
    </Page>
  );
}

/**
 * The phone's Options button and sheet. Its open state lives here, so opening the sheet re-renders
 * only this, not the page and its charts.
 */
function OptionsSheet({ summary, children }: { summary: string[]; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button
        size="sm"
        block
        icon={<IconFilter size={14} />}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('taproot_usage.options.button', { summary: summary.join(', ') })}
        onClick={() => setOpen(true)}
      >
        {summary.join(' · ')}
      </Button>
      <Dialog
        open={open}
        onClose={close}
        closeOnOutside
        title={t('taproot_usage.options.title')}
        footer={<Button onClick={close}>{t('common.done')}</Button>}
      >
        <div className={styles.stack}>{children}</div>
      </Dialog>
    </>
  );
}
