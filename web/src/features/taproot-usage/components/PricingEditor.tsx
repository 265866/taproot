import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BlockerFunction } from 'react-router';
import {
  Button,
  Callout,
  CodeText,
  DataTable,
  EmptyState,
  IconButton,
  IconPlus,
  IconTrash,
  Section,
  StatusLabel,
  TextField,
  type TableColumn,
} from 'pergola';
import { orLost } from '@/features/authFiles/answers';
import { ChangedMeanwhile, UnclearAnswer, unreadable } from '@/features/taproot-settings/answers';
import { usePageConfirmation } from '@/hooks/usePageConfirmation';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useNotificationStore } from '@/stores';
import { taprootApi, type Price } from '@/services/api/taproot';
import { useTaprootQuery } from '../hooks/useTaprootQuery';
import {
  PRICE_FIELDS,
  draftsChanged,
  draftsToPrices,
  isPriceList,
  matchPrice,
  mergePrices,
  rebaseDrafts,
  toDrafts,
  validateDrafts,
  type DraftErrors,
  type PriceDraft,
  type PriceMerge,
  type PriceField,
  type PriceFieldError,
} from '../logic/prices';
import { resetPricesConfirmation } from '../logic/resetPrices';
import { DASH, formatDateTime } from '../logic/format';
import { CONTENT } from './columns';
import { LoadingBar } from './LoadingBar';
import { LoadError } from './QueryError';
import styles from '../Usage.module.scss';

const FIELD_LABELS: Record<PriceField, string> = {
  input: 'taproot_usage.pricing.input',
  output: 'taproot_usage.pricing.output',
  cacheRead: 'taproot_usage.pricing.cache_read',
  cacheWrite5m: 'taproot_usage.pricing.cache_write_5m',
  cacheWrite1h: 'taproot_usage.pricing.cache_write_1h',
};

const ERROR_LABELS: Record<PriceFieldError, string> = {
  required: 'taproot_usage.pricing.error_required',
  duplicate: 'taproot_usage.pricing.error_duplicate',
  number: 'taproot_usage.pricing.error_number',
};

interface Props {
  /** Models seen in the selected range, for the coverage list. */
  models: readonly string[];
  onSaved: () => void;
}

interface PriceRow {
  draft: PriceDraft;
  errors: DraftErrors | undefined;
}

interface CoverageRow {
  model: string;
  /** The pattern that prices it, or null. */
  pattern: string | null;
}

const priceRowKey = (row: PriceRow) => row.draft.rowId;
const coverageKey = (row: CoverageRow) => row.model;

export function PricingEditor({ models, onSaved }: Props) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const showConfirmation = usePageConfirmation();
  const readPrices = async () => {
    const answer = await taprootApi.prices();
    if (!isPriceList(answer?.prices)) throw unreadable(t);
    return answer;
  };
  const query = useTaprootQuery('prices', readPrices);
  const [saved, setSaved] = useState<Price[] | null>(null);
  const [drafts, setDrafts] = useState<PriceDraft[]>([]);
  const latest = useRef(drafts);
  useEffect(() => {
    latest.current = drafts;
  });
  const [saving, setSaving] = useState(false);
  /** Rows edited here that somebody else has saved otherwise since. */
  const [conflicts, setConflicts] = useState<PriceMerge['conflicts']>([]);
  const [showErrors, setShowErrors] = useState(false);
  const newRowCounter = useRef(0);

  const show = (prices: Price[]) => {
    setSaved(prices);
    setDrafts(toDrafts(prices));
    setConflicts([]);
    setShowErrors(false);
  };

  useEffect(() => {
    if (!query.data) return;
    show(query.data.prices);
  }, [query.data]);

  const errors = useMemo(() => validateDrafts(drafts), [drafts]);
  const dirty = saved !== null && draftsChanged(drafts, saved);

  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => {
      if (!dirty) return false;
      if (currentLocation.pathname !== nextLocation.pathname) return true;
      return new URLSearchParams(nextLocation.search).get('tab') !== 'pricing';
    },
    [dirty]
  );
  const dialog = useMemo(
    () => ({
      title: t('taproot_usage.pricing.unsaved_title'),
      message: t('taproot_usage.pricing.unsaved_message'),
      confirmText: t('taproot_usage.pricing.unsaved_confirm'),
      cancelText: t('taproot_usage.pricing.unsaved_cancel'),
    }),
    [t]
  );
  useUnsavedChangesGuard({ shouldBlock, dialog });

  const addRow = () => {
    newRowCounter.current += 1;
    setDrafts((list) => [
      ...list,
      {
        rowId: `new-${newRowCounter.current}`,
        modelPattern: '',
        values: { input: '', output: '', cacheRead: '', cacheWrite5m: '0', cacheWrite1h: '0' },
        source: '',
        updatedAt: '',
      },
    ]);
  };

  const save = async () => {
    if (!saved || !dirty || saving) return;
    if (errors.size > 0) {
      setShowErrors(true);
      showNotification(t('taproot_usage.pricing.invalid'), 'error');
      return;
    }
    setSaving(true);
    try {
      const { prices: now } = await readPrices();
      const merged = mergePrices(saved, draftsToPrices(drafts), now);
      if (merged.conflicts.length > 0) {
        setSaved(now);
        setDrafts(rebaseDrafts(drafts, latest.current, merged.prices));
        setConflicts(merged.conflicts);
        throw new ChangedMeanwhile(t);
      }
      const answer = await orLost(taprootApi.putPrices(merged.prices));
      // Without a table in the answer, the one that is saved says how it went.
      const stored = isPriceList(answer?.prices)
        ? answer.prices
        : (await readPrices().catch(() => null))?.prices;
      // The whole table was written, so a row that is not in it was left out.
      if (!stored || draftsChanged(toDrafts(merged.prices), stored)) throw new UnclearAnswer(t);
      setSaved(stored);
      // What was typed while the save ran stays an unsaved change.
      setDrafts(rebaseDrafts(drafts, latest.current, stored));
      setConflicts([]);
      setShowErrors(false);
      showNotification(t('taproot_usage.pricing.saved'), 'success');
      onSaved();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof UnclearAnswer) showNotification(message, 'warning');
      else showNotification(t('taproot_usage.pricing.save_failed', { message }), 'error');
    } finally {
      setSaving(false);
    }
  };

  const resetToShipped = () =>
    showConfirmation(
      resetPricesConfirmation(t, {
        reset: async () => {
          const result = await orLost(taprootApi.resetPrices());
          if (!result || !isPriceList(result.prices)) throw new UnclearAnswer(t);
          return result;
        },
        onReset: (prices) => {
          show(prices);
          showNotification(t('taproot_usage.pricing.reset_shipped_done'), 'success');
          onSaved();
        },
        onError: (message) =>
          showNotification(t('taproot_usage.pricing.reset_shipped_failed', { message }), 'error'),
      })
    );

  const coverage = useMemo(() => {
    const patterns = drafts.map((d) => ({ modelPattern: d.modelPattern.trim() }));
    return [...models].sort().map((model): CoverageRow => {
      const match = matchPrice(model, patterns);
      return { model, pattern: match ? match.modelPattern : null };
    });
  }, [drafts, models]);

  const rows = useMemo(
    () =>
      drafts.map((draft): PriceRow => ({
        draft,
        errors: showErrors ? errors.get(draft.rowId) : undefined,
      })),
    [drafts, errors, showErrors]
  );
  const columns = useMemo((): TableColumn<PriceRow>[] => {
    const update = (rowId: string, patch: (draft: PriceDraft) => PriceDraft) =>
      setDrafts((list) => list.map((d) => (d.rowId === rowId ? patch(d) : d)));
    const nameOf = (draft: PriceDraft) =>
      draft.modelPattern.trim() || t('taproot_usage.pricing.new_row');
    const problem = (error: PriceFieldError | undefined) =>
      error ? <span className={styles.error}>{t(ERROR_LABELS[error])}</span> : null;
    return [
      {
        id: 'pattern',
        header: t('taproot_usage.pricing.pattern'),
        width: 'minmax(190px, 1fr)',
        wrap: true,
        cell: ({ draft, errors: found }) => (
          <span className={styles.cell}>
            <TextField
              size="sm"
              mono
              value={draft.modelPattern}
              aria-label={t('taproot_usage.pricing.pattern')}
              invalid={Boolean(found?.modelPattern)}
              onValueChange={(modelPattern) =>
                update(draft.rowId, (row) => ({ ...row, modelPattern }))
              }
            />
            {problem(found?.modelPattern)}
          </span>
        ),
      },
      ...PRICE_FIELDS.map((field): TableColumn<PriceRow> => ({
        id: field,
        header: t(FIELD_LABELS[field]),
        kind: 'number',
        width: 'max(84px, 8.5cqi)',
        wrap: true,
        cell: ({ draft, errors: found }) => (
          <span className={styles.cell}>
            <TextField
              size="sm"
              className={styles.number}
              inputMode="decimal"
              value={draft.values[field]}
              aria-label={`${nameOf(draft)} ${t(FIELD_LABELS[field])}`}
              invalid={Boolean(found?.values[field])}
              onValueChange={(value) =>
                update(draft.rowId, (row) => ({
                  ...row,
                  values: { ...row.values, [field]: value },
                }))
              }
            />
            {problem(found?.values[field])}
          </span>
        ),
      })),
      {
        id: 'source',
        header: t('taproot_usage.pricing.source'),
        kind: 'muted',
        width: 'max(180px, 18cqi)',
        wrap: true,
        cell: ({ draft }) => draft.source || DASH,
      },
      {
        id: 'updated',
        width: CONTENT,
        header: t('taproot_usage.pricing.updated'),
        kind: 'muted',
        cell: ({ draft }) => (draft.updatedAt ? formatDateTime(draft.updatedAt) : DASH),
      },
      {
        id: 'remove',
        header: '',
        name: t('common.delete'),
        kind: 'actions',
        width: '48px',
        cell: ({ draft }) => (
          <IconButton
            size="sm"
            variant="danger-quiet"
            label={t('taproot_usage.pricing.remove', { pattern: nameOf(draft) })}
            icon={<IconTrash size={14} />}
            onClick={() => setDrafts((list) => list.filter((row) => row.rowId !== draft.rowId))}
          />
        ),
      },
    ];
  }, [t]);
  const coverageColumns = useMemo(
    (): TableColumn<CoverageRow>[] => [
      {
        id: 'model',
        header: t('taproot_usage.pricing.coverage_model'),
        kind: 'code',
        cell: ({ model }) => model,
      },
      {
        id: 'price',
        header: t('taproot_usage.pricing.coverage_price'),
        wrap: true,
        card: { line: 2 },
        cell: ({ pattern }) =>
          pattern !== null ? (
            <CodeText>{pattern}</CodeText>
          ) : (
            <StatusLabel tone="warning">{t('taproot_usage.pricing.coverage_none')}</StatusLabel>
          ),
      },
    ],
    [t]
  );

  if (query.error && !saved) {
    return <LoadError message={query.error.message} onRetry={query.reload} />;
  }

  return (
    <>
      <Callout tone="warning">{t('taproot_usage.pricing.reprice_note')}</Callout>
      {query.loading && !saved ? <LoadingBar /> : null}
      <Section title={t('taproot_usage.pricing.title')} caption={t('taproot_usage.pricing.desc')}>
        {saved && drafts.length === 0 ? (
          <EmptyState look="line" title={t('taproot_usage.pricing.empty')} />
        ) : null}
        {drafts.length > 0 ? (
          <DataTable
            label={t('taproot_usage.pricing.title')}
            columns={columns}
            rows={rows}
            rowKey={priceRowKey}
            presorted
            cardsBelow={false}
          />
        ) : null}
      </Section>
      <p className={styles.note}>{t('taproot_usage.pricing.openai_note')}</p>
      {conflicts.length > 0 && (
        <Callout tone="warning" announce="soon">
          {t('taproot_settings.changed_by_others', {
            values: conflicts
              .map(({ modelPattern, theirs }) =>
                theirs
                  ? `${modelPattern}: ${PRICE_FIELDS.map((field) => theirs[field]).join(' / ')}`
                  : `${modelPattern}: —`
              )
              .join('; '),
          })}
        </Callout>
      )}
      <div className={styles.controls}>
        <Button icon={<IconPlus />} onClick={addRow} disabled={!saved}>
          {t('taproot_usage.pricing.add')}
        </Button>
        <Button
          variant="primary"
          onClick={() => void save()}
          disabled={!dirty}
          busy={saving}
          busyLabel={t('taproot_usage.pricing.saving')}
        >
          {t('taproot_usage.pricing.save')}
        </Button>
        <Button
          disabled={!dirty || saving}
          onClick={() => {
            if (!saved) return;
            show(saved);
          }}
        >
          {t('taproot_usage.pricing.reset')}
        </Button>
        <Button disabled={!saved || saving} onClick={resetToShipped}>
          {t('taproot_usage.pricing.reset_shipped')}
        </Button>
      </div>

      {coverage.length > 0 ? (
        <Section
          title={t('taproot_usage.pricing.coverage_title')}
          caption={t('taproot_usage.pricing.coverage_desc')}
        >
          <DataTable
            label={t('taproot_usage.pricing.coverage_title')}
            columns={coverageColumns}
            rows={coverage}
            rowKey={coverageKey}
            presorted
          />
        </Section>
      ) : null}
    </>
  );
}
