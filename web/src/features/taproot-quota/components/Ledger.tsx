import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState, IconSearch, SearchField, Section, Select } from 'pergola';
import { MaskedValueChip } from '@/components/common/MaskedValueChip';
import { getTypeLabel } from '@/features/authFiles/constants';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useNow } from '@/hooks/useNow';
import type { AuthFileItem, ResolvedTheme } from '@/types';
import type { QuotaFileEntry } from '../live/logic';
import type { ProviderGroup } from '../model/fromApi';
import {
  LEDGER_SORTS,
  buildLedger,
  credentialRetryAt,
  matchesSearch,
  renderedLedgerRows,
  sortLedgerRows,
  type CredentialFacts,
  type LedgerColumn,
  type LedgerRow as LedgerRowModel,
  type LedgerSort,
} from '../model/ledger';
import { LiveQuotaGrid } from './LiveQuota';
import { LedgerRow } from './LedgerRow';
import { ProviderIcon } from './ProviderIcon';
import { windowTitle } from './ledgerText';
import styles from './Ledger.module.scss';

type LedgerView = 'ledger' | 'cards';
type Grouping = 'provider' | 'none';

const matchesLabelSearch = (row: LedgerRowModel, _file: AuthFileItem | undefined, query: string) =>
  matchesSearch(row, query);

interface LedgerProps {
  groups: ProviderGroup[];
  /** Credential files by the account key the rows use. */
  fileByIndex: ReadonlyMap<string, AuthFileItem>;
  showEmails: boolean;
  resolvedTheme: ResolvedTheme;
  liveByAuthIndex: Map<string, QuotaFileEntry>;
  /** The search text; the owner keeps it so it can act on the rows shown. */
  query: string;
  onQueryChange: (query: string) => void;
  /** How a row matches the search; label, email, and file name by default. */
  matchesQuery?: (row: LedgerRowModel, file: AuthFileItem | undefined, query: string) => boolean;
  /** Hides rows besides the search, such as a status filter. */
  rowFilter?: (row: LedgerRowModel, file: AuthFileItem | undefined) => boolean;
  /** Whether filters outside the ledger (tab, status) narrow the rows; the empty state says so. */
  filtersActive?: boolean;
  /** Offered when the search or filters leave no rows. */
  onClearFilters?: () => void;
  /** Controls placed after the view, grouping, and sort selects. */
  toolbarExtra?: ReactNode;
  renderLeading?: (row: LedgerRowModel, file: AuthFileItem | undefined) => ReactNode;
  renderTrailing?: (row: LedgerRowModel, file: AuthFileItem | undefined) => ReactNode;
  /**
   * The auth indexes of the rows on screen in the ledger view, after search, filters, and
   * collapsed groups; empty in the Cards view. Called when that set changes.
   */
  onRenderedRowsChange?: (authIndexes: string[]) => void;
}

/** The account ledger under the quota charts. */
export function Ledger({
  groups,
  fileByIndex,
  showEmails,
  resolvedTheme,
  liveByAuthIndex,
  query,
  onQueryChange,
  matchesQuery = matchesLabelSearch,
  rowFilter,
  filtersActive = false,
  onClearFilters,
  toolbarExtra,
  renderLeading,
  renderTrailing,
  onRenderedRowsChange,
}: LedgerProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const now = useNow();
  const listsId = useId();
  // While emails are hidden, a search holding one becomes a masked chip once the field loses
  // focus, so the page never carries it; clearing the chip brings the field back. While typing,
  // the field shows what is typed.
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const focusSearchRef = useRef(false);
  const searchHidden = !searchFocused && mask(query) !== query;
  useEffect(() => {
    if (searchHidden || !focusSearchRef.current) return;
    focusSearchRef.current = false;
    searchInputRef.current?.focus();
  }, [searchHidden]);
  const [sort, setSort] = useState<LedgerSort>('default');
  const [grouping, setGrouping] = useState<Grouping>('provider');
  const [view, setView] = useState<LedgerView>('ledger');
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());

  const facts = useMemo(() => {
    const out = new Map<string, CredentialFacts>();
    for (const [index, file] of fileByIndex) {
      out.set(index, {
        fileName: file.name,
        nextRetryAfter: credentialRetryAt(file),
        ...(Number.isSafeInteger(file.priority) ? { priority: file.priority } : {}),
      });
    }
    return out;
  }, [fileByIndex]);
  const ledger = useMemo(() => buildLedger(groups, facts, now), [groups, facts, now]);

  const filtered = ledger.map((group) => ({
    ...group,
    shown: sortLedgerRows(
      group.rows.filter(
        (row) =>
          matchesQuery(row, fileByIndex.get(row.authIndex), query) &&
          (!rowFilter || rowFilter(row, fileByIndex.get(row.authIndex)))
      ),
      sort
    ),
  }));
  const anyShown = filtered.some((group) => group.shown.length > 0);

  const rendered = renderedLedgerRows(filtered, { view, grouping, hidden });
  const renderedKey = rendered.map((row) => row.authIndex).join('\n');
  useEffect(() => {
    onRenderedRowsChange?.(renderedKey ? renderedKey.split('\n') : []);
  }, [onRenderedRowsChange, renderedKey]);

  const toggle = (provider: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) next.delete(provider);
      else next.add(provider);
      return next;
    });

  const renderRow = (row: LedgerRowModel, columns: LedgerColumn[]) => {
    const file = fileByIndex.get(row.authIndex);
    return (
      <LedgerRow
        key={row.authIndex}
        row={row}
        columns={columns}
        now={now}
        showEmails={showEmails}
        icon={<ProviderIcon provider={row.provider} theme={resolvedTheme} />}
        leading={renderLeading?.(row, file)}
        trailing={renderTrailing?.(row, file)}
      />
    );
  };

  const flatRows = () => {
    const columnsByProvider = new Map(filtered.map((g) => [g.provider, g.columns]));
    const span = Math.max(1, ...filtered.map((g) => g.rows.length));
    const rows = filtered.flatMap((group, groupIndex) =>
      group.shown.map((row) => ({ ...row, order: groupIndex * span + row.order }))
    );
    return sortLedgerRows(rows, sort).map((row) =>
      renderRow(row, columnsByProvider.get(row.provider) ?? [])
    );
  };

  const visibleEntries = filtered
    .flatMap((group) => (hidden.has(group.provider) && grouping === 'provider' ? [] : group.shown))
    .map((row) => liveByAuthIndex.get(row.authIndex))
    .filter((entry): entry is QuotaFileEntry => entry !== undefined);

  return (
    <section className={styles.ledger} aria-label={t('taproot_quota.ledger.title')}>
      <div className={styles.toolbar}>
        {searchHidden ? (
          <div className={styles.search} data-masked>
            <IconSearch size={14} />
            <MaskedValueChip
              value={query}
              label={t('taproot_quota.ledger.search_label')}
              onClear={() => {
                focusSearchRef.current = true;
                onQueryChange('');
              }}
            />
          </div>
        ) : (
          <div
            className={styles.search}
            onFocus={() => setSearchFocused(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setSearchFocused(false);
            }}
          >
            <SearchField
              ref={searchInputRef}
              label={t('taproot_quota.ledger.search_label')}
              placeholder={t('taproot_quota.ledger.search')}
              value={query}
              onChange={onQueryChange}
            />
          </div>
        )}
        <div className={styles.selects}>
          <Select
            value={view}
            onChange={setView}
            options={[
              { value: 'ledger', label: t('taproot_quota.ledger.view_ledger') },
              { value: 'cards', label: t('taproot_quota.ledger.view_cards') },
            ]}
            label={t('taproot_quota.ledger.view_label')}
          />
          <Select
            value={grouping}
            onChange={setGrouping}
            options={[
              { value: 'provider', label: t('taproot_quota.ledger.group_provider') },
              { value: 'none', label: t('taproot_quota.ledger.group_none') },
            ]}
            label={t('taproot_quota.ledger.group_label')}
          />
          <Select
            value={sort}
            onChange={setSort}
            options={LEDGER_SORTS.map((value) => ({
              value,
              label: t(`taproot_quota.ledger.sort_${value}`),
            }))}
            label={t('taproot_quota.ledger.sort_label')}
          />
          {toolbarExtra}
        </div>
      </div>

      {!anyShown ? (
        <EmptyState
          look="line"
          kind={query.trim() || filtersActive ? 'no-match' : 'none'}
          title={
            query.trim()
              ? t('taproot_quota.ledger.no_match', { query: mask(query.trim()) })
              : filtersActive
                ? t('taproot_quota.ledger.no_filter_match')
                : t('taproot_quota.ledger.no_accounts')
          }
          action={
            onClearFilters &&
            (query.trim() || filtersActive) && (
              <Button size="sm" onClick={onClearFilters}>
                {t('taproot_quota.ledger.clear_filters')}
              </Button>
            )
          }
        />
      ) : view === 'cards' ? (
        <LiveQuotaGrid entries={visibleEntries} />
      ) : grouping === 'none' ? (
        <Card as="div" padding="none">
          <ul className={styles.rows}>{flatRows()}</ul>
        </Card>
      ) : (
        filtered.map((group) => {
          if (group.shown.length === 0) return null;
          const open = !hidden.has(group.provider);
          const label = getTypeLabel(t, group.provider);
          const listId = `${listsId}-${group.provider}`;
          const pools = group.subPools.length > 0 && (
            <dl className={styles.subPools} data-last={!open || undefined}>
              {group.subPools.map((pool) => (
                <div key={pool.window}>
                  <dt>{windowTitle(t, pool)}</dt>
                  <dd>
                    <strong>{pool.remainingPercent}%</strong>{' '}
                    <span>
                      {t('taproot_quota.ledger.sub_pool_of', {
                        capacity: `${pool.capacityPercent}%`,
                      })}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          );
          return (
            <Section
              key={group.provider}
              headingLevel={3}
              title={label}
              icon={<ProviderIcon provider={group.provider} theme={resolvedTheme} />}
              caption={
                group.shown.length === group.rows.length
                  ? t('taproot_quota.ledger.credentials', { count: group.rows.length })
                  : t('taproot_quota.ledger.credentials_filtered', {
                      shown: group.shown.length,
                      count: group.rows.length,
                    })
              }
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={open}
                  aria-controls={listId}
                  aria-label={t(
                    open ? 'taproot_quota.ledger.hide_rows' : 'taproot_quota.ledger.show_rows',
                    { provider: label }
                  )}
                  onClick={() => toggle(group.provider)}
                >
                  {t(open ? 'taproot_quota.ledger.hide' : 'taproot_quota.ledger.show')}
                </Button>
              }
              frame={open || pools ? 'rows' : 'none'}
            >
              {pools}
              <ul id={listId} className={styles.rows} hidden={!open}>
                {open && group.shown.map((row) => renderRow(row, group.columns))}
              </ul>
            </Section>
          );
        })
      )}
    </section>
  );
}
