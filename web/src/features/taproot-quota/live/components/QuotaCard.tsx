/**
 * Provider quota card: identity, loading/error state, quota body, and actions.
 * Claude observations remain visible while refreshing or after a failed read.
 */

import { useTranslation } from 'react-i18next';
import { Button, Callout, Card, IconRefresh, Skeleton } from 'pergola';
import type { ClaudeQuotaState, ResolvedTheme } from '@/types';
import { resolveQuotaErrorMessage } from '@/utils/quota';
import { getQuotaDisplayName } from '@/utils/quota/identity';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useNow } from '@/hooks/useNow';
import { formatElapsed } from '@/utils/quota/relativeTime';
import { getTypeLabel } from '@/features/authFiles/constants';
import { bindQuotaClasses } from '../types';
import { QUOTA_ADAPTERS, type QuotaCardState } from '../providers';
import { isQuotaRefreshDisabled, type QuotaFileEntry } from '../logic';
import { ProviderIcon } from '../../components/ProviderIcon';
import { useClaudeQuotaPanel } from '../../components/claude/useClaudeQuotaPanel';
import { hasClaudeUsageData } from '../providers/claude/data';
import bodyStyles from './QuotaBody.module.scss';
import styles from './QuotaCard.module.scss';

/** Bind the quota-page styles to the shared rendering contract. */
const quotaClasses = bindQuotaClasses(bodyStyles, 'QuotaBody.module.scss');

export type QuotaCardProps = {
  entry: QuotaFileEntry;
  quota?: QuotaCardState;
  resolvedTheme: ResolvedTheme;
  canRefresh: boolean;
  resetting: boolean;
  onRefresh: () => void;
  onReset: () => void;
};

export function QuotaCard(props: QuotaCardProps) {
  const { entry, quota, resolvedTheme, canRefresh, resetting, onRefresh, onReset } = props;
  const { t, i18n } = useTranslation();
  const now = useNow();
  const adapter = QUOTA_ADAPTERS[entry.type];
  const file = entry.file;
  const retainedClaudeUsage =
    entry.type === 'claude' && hasClaudeUsageData(quota as ClaudeQuotaState | undefined);
  const { mask } = useEmailMask();
  const displayName = mask(getQuotaDisplayName(file));

  const status = quota?.status ?? 'idle';
  const readAge =
    quota?.readAt === undefined ? null : formatElapsed(quota.readAt, now, i18n.resolvedLanguage);
  const loading = status === 'loading';
  const claudeQuota = entry.type === 'claude' ? (quota as ClaudeQuotaState | undefined) : undefined;
  const claude = useClaudeQuotaPanel({
    file,
    name: displayName,
    surface: 'card',
    usage: claudeQuota?.limits ?? null,
    usageReadAt: quota?.readAt ?? null,
    preferGrantRead: false,
    enabled: entry.type === 'claude' && status !== 'idle',
    disabled: !canRefresh || loading || resetting,
    refreshToken: quota,
    onRefresh,
    now,
  });
  const providerType =
    entry.type === 'plugin'
      ? String(
          file.quotaProvider ?? file['quota_provider'] ?? file.provider ?? file.type ?? 'plugin'
        )
      : entry.type;
  const typeLabel = getTypeLabel(t, providerType);
  const errorMessage = resolveQuotaErrorMessage(
    t,
    quota?.errorStatus,
    quota?.error || t('common.unknown_error')
  );
  // The limits follow the plan row, and the resets follow every other row.
  const showClaudeReset = entry.type === 'claude' && status === 'success';
  const claudeAfterPlan = showClaudeReset ? (
    <>
      {claude.notice}
      {claude.limits}
    </>
  ) : undefined;
  const claudeAfterWindows = showClaudeReset ? (
    <>
      {claude.message && (
        <div role="status" className={quotaClasses.codexResetCreditsError}>
          {t(`claude_reset.${claude.message}`)}
        </div>
      )}
      {claude.resets}
    </>
  ) : undefined;
  const showReset =
    status === 'success' &&
    Boolean(adapter.resetQuota) &&
    quota !== undefined &&
    Boolean(adapter.canResetQuota?.(quota));

  return (
    <Card
      as="article"
      className={styles.card}
      icon={
        <span title={typeLabel}>
          <ProviderIcon provider={providerType} theme={resolvedTheme} />
        </span>
      }
      title={displayName}
      footer={
        status !== 'idle' && (
          <div className={styles.actions}>
            {status === 'success' && quota?.readAt !== undefined && (
              <span className={styles.readAt}>
                {readAge === null
                  ? t('taproot_quota.live.read_just_now')
                  : t('taproot_quota.live.read_at', { relative: readAge })}
              </span>
            )}
            {showReset && (
              <Button
                size="sm"
                icon={<IconRefresh size={13} />}
                onClick={onReset}
                busy={resetting}
                disabled={!canRefresh || loading}
              >
                {t('codex_quota.reset_button')}
              </Button>
            )}
            <Button
              size="sm"
              icon={<IconRefresh size={13} />}
              onClick={onRefresh}
              busy={loading}
              disabled={isQuotaRefreshDisabled(canRefresh, loading, resetting || claude.busy)}
              title={t('auth_files.quota_refresh_hint')}
            >
              {t('auth_files.quota_refresh_single')}
            </Button>
          </div>
        )
      }
    >
      <div className={styles.body}>
        {status === 'idle' ? (
          <Button
            block
            variant="ghost"
            icon={<IconRefresh size={15} />}
            onClick={onRefresh}
            disabled={!canRefresh}
          >
            {t(`${adapter.i18nPrefix}.idle`)}
          </Button>
        ) : loading && !retainedClaudeUsage ? (
          <div aria-busy="true">
            <span className={styles.srOnly}>{t(`${adapter.i18nPrefix}.loading`)}</span>
            <Skeleton lines={4} />
          </div>
        ) : status === 'error' ? (
          <Callout tone="danger" look="line">
            {mask(t(`${adapter.i18nPrefix}.load_failed`, { message: errorMessage }))}
          </Callout>
        ) : quota && !retainedClaudeUsage ? (
          <adapter.Body
            quota={quota}
            readAt={quota.readAt}
            classes={quotaClasses}
            afterPlan={claudeAfterPlan}
            afterWindows={claudeAfterWindows}
          />
        ) : !retainedClaudeUsage ? (
          <div className={quotaClasses.quotaMessage}>{t(`${adapter.i18nPrefix}.idle`)}</div>
        ) : null}
        {loading && retainedClaudeUsage && (
          <div role="status" aria-busy="true" className={quotaClasses.quotaMessage}>
            {t(`${adapter.i18nPrefix}.loading`)}
          </div>
        )}
        {retainedClaudeUsage && quota && (
          <adapter.Body
            quota={quota}
            readAt={quota.readAt}
            classes={quotaClasses}
            afterPlan={claudeAfterPlan}
            afterWindows={claudeAfterWindows}
          />
        )}
      </div>
    </Card>
  );
}
