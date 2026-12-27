import { useTranslation } from 'react-i18next';
import { Headline, LinkButton, Skeleton, type HeadlineState } from 'pergola';
import type { ServerStatus, VerdictState } from '@/services/api/taprootStatus';
import type { Read } from '../hooks/useDashboardData';
import { failedLogsLink } from '../model/links';
import styles from './Main.module.scss';

const STATE: Record<VerdictState, HeadlineState> = {
  normal: 'good',
  degraded: 'warning',
  down: 'problem',
};

/** As long as the detail usually is, so that it takes as many lines, and nothing moves as it comes. */
const DETAIL_ROOM = 'detail '.repeat(11);

/**
 * The right-now verdict from `GET /status`: normal, degraded, or down, with the detail line. It is
 * the page's main heading. A degraded or down verdict links to the last 15 minutes of failed
 * requests.
 */
export function Verdict({ status, onRetry }: { status: Read<ServerStatus>; onRetry: () => void }) {
  const { t } = useTranslation();
  const { data } = status;
  const error = status.quiet ? null : status.error;

  // An answer without a headline says nothing about the server either.
  if (!data?.headline) {
    const loading = !data && !status.error;
    return (
      <Headline
        state={loading ? 'loading' : 'unknown'}
        title={t(loading ? 'dashboard.verdict.loading' : 'dashboard.verdict.unknown')}
        detail={
          loading ? (
            <span className={styles.expected} aria-hidden="true">
              <span>{DETAIL_ROOM}</span>
              <Skeleton width="min(100%, 220px)" />
            </span>
          ) : status.error && status.quiet ? (
            t('console.not_loaded')
          ) : undefined
        }
        error={error}
        onRetry={onRetry}
      />
    );
  }

  return (
    <Headline
      state={STATE[data.state]}
      title={data.headline}
      detail={data.detail}
      stale={status.error !== null}
      error={error}
      onRetry={onRetry}
      action={
        data.state === 'normal' ? undefined : (
          <LinkButton size="sm" arrow href={failedLogsLink('15m')}>
            {t('dashboard.verdict.see_failures')}
          </LinkButton>
        )
      }
    />
  );
}
