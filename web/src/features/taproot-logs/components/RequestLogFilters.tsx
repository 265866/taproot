import { useTranslation } from 'react-i18next';
import { Button, FilterBar, Select } from 'pergola';
import {
  DEFAULT_QUERY,
  RANGE_PRESETS,
  STATUS_FILTERS,
  activeFilterCount,
  type RequestLogQuery,
} from '../model/query';
import { DebouncedField, MaskableField } from './DebouncedField';
import styles from './RequestLogFilters.module.scss';

export function RequestLogFilters({
  query,
  onChange,
  accounts,
  models,
}: {
  query: RequestLogQuery;
  onChange: (next: RequestLogQuery) => void;
  accounts: { value: string; label: string }[];
  models: string[];
}) {
  const { t } = useTranslation();
  const set = <K extends keyof RequestLogQuery>(key: K, value: RequestLogQuery[K]) =>
    onChange({ ...query, [key]: value });
  const active = activeFilterCount(query);
  const accountOptions = [
    { value: '', label: t('taproot_logs.filters.all_accounts') },
    ...accounts,
  ];
  if (query.authIndex && !accounts.some((option) => option.value === query.authIndex)) {
    accountOptions.push({ value: query.authIndex, label: query.authIndex });
  }

  return (
    <FilterBar
      label={t('taproot_logs.filters.label')}
      search={
        <MaskableField
          search
          value={query.q}
          onCommit={(value) => set('q', value)}
          label={t('taproot_logs.filters.search')}
          placeholder={t('taproot_logs.filters.search_placeholder')}
        />
      }
    >
      <Select
        size="sm"
        value={query.range}
        onChange={(value) => set('range', value)}
        label={t('taproot_logs.filters.range')}
        options={RANGE_PRESETS.map((range) => ({
          value: range,
          label: t(`taproot_logs.filters.range_${range}`),
        }))}
      />
      <Select
        size="sm"
        value={query.status}
        onChange={(value) => set('status', value)}
        label={t('taproot_logs.filters.status')}
        options={[
          ...STATUS_FILTERS.map((status) => ({
            value: status as string,
            label: t(`taproot_logs.filters.status_${status || 'all'}`),
          })),
          ...(query.status && !(STATUS_FILTERS as readonly string[]).includes(query.status)
            ? [{ value: query.status, label: query.status }]
            : []),
        ]}
      />
      <Select
        size="sm"
        value={query.authIndex}
        onChange={(value) => set('authIndex', value)}
        label={t('taproot_logs.filters.account')}
        options={accountOptions}
      />
      <div className={styles.field}>
        <DebouncedField
          value={query.model}
          onCommit={(value) => set('model', value)}
          label={t('taproot_logs.filters.model')}
          placeholder={t('taproot_logs.filters.model')}
          suggestions={models}
        />
      </div>
      <div className={styles.field}>
        <MaskableField
          value={query.sessionId}
          onCommit={(value) => set('sessionId', value)}
          label={t('taproot_logs.filters.session')}
          placeholder={t('taproot_logs.filters.session')}
        />
      </div>
      {active > 0 && (
        <Button variant="ghost" size="sm" onClick={() => onChange(DEFAULT_QUERY)}>
          {t('taproot_logs.filters.reset', { count: active })}
        </Button>
      )}
    </FilterBar>
  );
}
