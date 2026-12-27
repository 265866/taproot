import { useContext, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Callout,
  NeedsYouList,
  Section,
  type NeedsYouAction,
  type NeedsYouItem,
  type Severity,
} from 'pergola';
import { IconSmartphone } from '@/components/icons';
import type {
  Attention,
  AttentionItem,
  AttentionSeverityLevel,
} from '@/services/api/taprootStatus';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useNotificationStore } from '@/stores';
import { formatFileSize } from '@/utils/format';
import { getErrorMessage } from '@/utils/helpers';
import type { Read } from '../hooks/useDashboardData';
import { NeedsYouRunsContext, occurrenceOf, useFixRuns } from '../hooks/needsYouRuns';
import { useReservedHeight } from '../hooks/useReservedHeight';
import { itemAction, itemCategoryKey, shortLabelKey } from '../model/attentionActions';
import {
  AccountGoneError,
  AccountReplacedError,
  UnclearAnswerError,
  backupNow,
  enableAccount,
} from '../model/inlineActions';
import styles from './Main.module.scss';

/** Between an empty list and a long one, so that Pools under it moves little on a first visit. */
const TWO_ITEMS = 240;

interface NeedsYouProps {
  attention: Read<Attention>;
  /** No account yet: the calm line says nothing needs the user *yet*. */
  firstRun: boolean;
  loggingToFile: boolean | null;
  onRetry: () => void;
  /** Runs after a fix, so the item, its badge, the pools, and the verdict update together. */
  onChanged: () => void;
}

const SEVERITY: Record<AttentionSeverityLevel, Severity> = {
  blocking: 'blocking',
  at_risk: 'at-risk',
  overdue: 'overdue',
  waiting: 'waiting',
};

/** The rail's first section: one row per item from `GET /attention`, each with one fix. */
export function NeedsYou({
  attention,
  firstRun,
  loggingToFile,
  onRetry,
  onChanged,
}: NeedsYouProps) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { mask } = useEmailMask();
  const own = useFixRuns();
  const runs = useContext(NeedsYouRunsContext) ?? own;
  const { data, error } = attention;
  const [sectionRef, reservedStyle] = useReservedHeight('needs', {
    loading: !data && !error,
    loaded: data !== null,
    firstTime: TWO_ITEMS,
  });

  // The list shows how a fix went. Once the user has left the page, a toast says it instead.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const fix = (item: AttentionItem, task: () => Promise<string>) => async () => {
    try {
      const message = await task();
      if (!here.current) showNotification(message, 'success');
      onChanged();
      return message;
    } catch (failure: unknown) {
      const isGone = failure instanceof AccountGoneError;
      const isReplaced = failure instanceof AccountReplacedError;
      const isUnclear = failure instanceof UnclearAnswerError;
      const message = isGone
        ? t('dashboard.needs.enable_gone')
        : isReplaced
          ? t('dashboard.needs.enable_replaced')
          : isUnclear
            ? t('dashboard.needs.unclear')
            : getErrorMessage(failure, t('dashboard.needs.action_failed'));
      if (!here.current) showNotification(`${item.title}: ${message}`, 'error');
      // It may have worked all the same, or the item is out of date, so the list reads again.
      if (isUnclear || isReplaced) onChanged();
      return Promise.reject(new Error(message));
    }
  };

  const actionOf = (item: AttentionItem): NeedsYouAction | undefined => {
    const action = itemAction(item, loggingToFile);
    if (action.kind === 'none') return undefined;
    if (action.kind === 'note') return { note: t(action.textKey) };
    const words = { label: t(action.labelKey), shortLabel: t(shortLabelKey(action.labelKey)) };
    switch (action.kind) {
      case 'link':
        return { ...words, href: action.to };
      case 'external':
        return { ...words, href: action.href, external: true };
      case 'enable':
        return {
          ...words,
          run: fix(item, async () => {
            await enableAccount({ title: item.title, authIndex: action.authIndex });
            return t('dashboard.needs.enable_done');
          }),
        };
      case 'backup':
        return {
          ...words,
          run: fix(item, async () => {
            const { bytes } = await backupNow();
            return t('dashboard.needs.backup_done', { size: formatFileSize(bytes) });
          }),
        };
    }
  };

  const items = (data?.items ?? []).map((item): NeedsYouItem => ({
    id: occurrenceOf(item),
    severity: SEVERITY[item.severity],
    category: t(itemCategoryKey(item)),
    since: item.since || null,
    title: item.title,
    detail: item.detail || undefined,
    icon: item.severity === 'waiting' ? <IconSmartphone size={17} /> : undefined,
    action: actionOf(item),
  }));
  const calm = firstRun ? 'dashboard.needs.clear_first_run' : 'dashboard.needs.clear';

  return (
    <div ref={sectionRef} className={styles.needs} style={reservedStyle}>
      {!data && attention.quiet ? (
        // The page says why above, so this must not say that nothing needs the user.
        <Section title={t('dashboard.needs.title')} unavailable />
      ) : (
        <NeedsYouList
          title={t('dashboard.needs.title')}
          items={items}
          runs={runs}
          empty={`${t(calm)}. ${t(`${calm}_detail`)}`}
          dateAfter={false}
          loading={!data && !error}
          error={attention.quiet ? null : error}
          stale={error !== null}
          onRetry={onRetry}
        />
      )}
      {runs.leftovers.map((run) => (
        <Callout key={run.id} tone="danger" look="line" announce="soon" title={mask(run.title)}>
          {mask(run.text)}
        </Callout>
      ))}
    </div>
  );
}
