import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  IconRefresh,
  Section,
  SegmentedControl,
  StatusLabel,
  Switch,
  type Tone,
} from 'pergola';
import { writeNotice } from '@/features/authFiles/answers';
import { useEmailMask } from '@/hooks/useEmailMask';
import { usePageConfirmation } from '@/hooks/usePageConfirmation';
import { useNow } from '@/hooks/useNow';
import { ledgerResetGrantSource } from '@/features/taproot-quota/live/providers/claude/resetGrantCache';
import {
  RESET_MODES,
  type ResetChoiceUpdate,
  type ResetMode,
  type ResetPlan,
  type ResetProvider,
  type ResetsOverview,
} from '@/services/api/resets';
import { TaprootApiError } from '@/services/api/taproot';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import {
  accountName,
  formatWhen,
  holdsCandidate,
  providerStacks,
  resetOutlooks,
  type PoolForecast,
} from '../model';
import type { ResetsData } from '../useResetsData';
import { HowItWorks } from './HowItWorks';
import { ResetCard } from './ResetCard';
import { ResetHistory } from './ResetHistory';
import { ResetSettingsForm } from './ResetSettingsForm';
import styles from '../ResetsPage.module.scss';

interface ClaudeResetsTabProps {
  overview: ResetsOverview;
  provider: ResetProvider;
  data: ResetsData;
  /** When Accounts forecasts the provider's pool to run out; null when it can't. */
  forecast: PoolForecast | null;
}

/**
 * The Claude tab: the mode and what taproot is doing; how it picks a reset, with the backstop; the
 * resets that can still be used, each with its choice; Advanced settings; and the history.
 */
export function ClaudeResetsTab({ overview, provider, data, forecast }: ClaudeResetsTabProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const now = useNow();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = usePageConfirmation();
  const [savingSettings, setSavingSettings] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyChoices, setBusyChoices] = useState<ReadonlySet<string>>(new Set());
  const { settings, plan } = overview;

  const notifyFailure = (error: unknown) =>
    showNotification(
      ...writeNotice(error, (message) => mask(t('resets.save_failed', { message })))
    );

  // The state disables the controls; the ref also stops a second save started before it renders.
  const settingsInFlight = useRef(false);
  const putSettings = async (update: Parameters<ResetsData['saveSettings']>[0]) => {
    if (settingsInFlight.current) throw new Error(t('resets.settings_busy'));
    settingsInFlight.current = true;
    setSavingSettings(true);
    try {
      return await data.saveSettings(update);
    } finally {
      settingsInFlight.current = false;
      setSavingSettings(false);
    }
  };

  const changeMode = (mode: ResetMode) => {
    const save = async () => {
      try {
        await putSettings({ mode });
        showNotification(t(`resets.mode_saved.${mode}`), 'success');
      } catch (error: unknown) {
        notifyFailure(error);
      }
    };
    if (mode !== 'live') {
      void save();
      return;
    }
    showConfirmation({
      title: t('resets.live_confirm_title'),
      message: t('resets.live_confirm'),
      confirmText: t('resets.live_confirm_button'),
      variant: 'danger',
      onConfirm: save,
    });
  };

  const changeBackstop = async (backstop: boolean) => {
    try {
      await putSettings({ backstop });
    } catch (error: unknown) {
      notifyFailure(error);
    }
  };

  const refreshGrants = async () => {
    setRefreshing(true);
    try {
      await data.refreshGrants();
      for (const account of provider.accounts) ledgerResetGrantSource.invalidate(account.authIndex);
      showNotification(t('resets.refreshed'), 'success');
    } catch (error: unknown) {
      if (error instanceof TaprootApiError && error.status === 429) {
        showNotification(
          error.retryAfter !== undefined
            ? t('resets.refresh_rate_limited', { seconds: error.retryAfter })
            : t('resets.refresh_rate_limited_bare'),
          'warning'
        );
      } else {
        showNotification(
          mask(t('resets.refresh_failed', { message: getErrorMessage(error) })),
          'error'
        );
      }
    } finally {
      setRefreshing(false);
    }
  };

  const changeChoice = async (key: string, updates: ResetChoiceUpdate[]) => {
    setBusyChoices((current) => new Set(current).add(key));
    try {
      await data.saveChoices(updates);
    } catch (error: unknown) {
      notifyFailure(error);
    } finally {
      setBusyChoices((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  const modeOptions = RESET_MODES.map((mode) => ({ value: mode, label: t(`resets.mode.${mode}`) }));
  const stacks = providerStacks(provider, plan.candidate, now);
  const outlooks = resetOutlooks(stacks, forecast);
  const readFailures = provider.accounts.filter((account) => account.read.error);
  const reads = provider.accounts
    .map((account) => (account.read.at ? Date.parse(account.read.at) : Number.NaN))
    .filter((ms) => !Number.isNaN(ms));
  const checked = reads.length ? formatWhen(new Date(Math.min(...reads)).toISOString(), now) : null;

  return (
    <div className={styles.panel}>
      <section className={styles.summary} aria-label={t('resets.controls_label')}>
        <div className={styles.summaryHead}>
          <div className={styles.control}>
            <span className={styles.controlLabel} aria-hidden="true">
              {t('resets.mode_label')}
            </span>
            {settings.mode ? (
              <fieldset className={styles.bareFieldset} disabled={savingSettings}>
                <SegmentedControl
                  options={modeOptions}
                  value={settings.mode}
                  onChange={(mode) => {
                    if (!savingSettings) changeMode(mode);
                  }}
                  label={t('resets.mode_label')}
                  size="sm"
                />
              </fieldset>
            ) : (
              <span className={styles.hint}>{t('resets.mode_unknown')}</span>
            )}
          </div>
          <PlanStatus plan={plan} />
        </div>
        <Switch
          checked={settings.backstop}
          busy={savingSettings}
          onChange={(value) => void changeBackstop(value)}
          label={t('resets.backstop')}
          description={t('resets.backstop_hint')}
        />
      </section>

      <Section
        title={t('resets.list.title')}
        caption={
          checked
            ? t('resets.list.checked', { relative: checked.relative })
            : t('resets.list.unchecked')
        }
        action={
          <Button
            variant="ghost"
            size="sm"
            icon={<IconRefresh size={14} />}
            busy={refreshing}
            busyLabel={t('resets.refreshing')}
            onClick={() => void refreshGrants()}
          >
            {t('resets.refresh')}
          </Button>
        }
      >
        {readFailures.map((account) => (
          <div key={account.authIndex} className={styles.readError}>
            <Callout look="line" tone="danger" announce="soon">
              {mask(
                t('resets.account.read_error', {
                  account: accountName(account, t),
                  message: account.read.error,
                })
              )}
            </Callout>
          </div>
        ))}
        {stacks.length === 0 ? (
          <EmptyState look="line" title={t('resets.list.empty')} />
        ) : (
          <ul className={styles.cards}>
            {stacks.map((stack) => (
              <ResetCard
                key={stack.key}
                provider={provider.provider}
                stack={stack}
                outlook={outlooks.get(stack.key) ?? null}
                settings={settings}
                nextUp={settings.mode === 'live' && holdsCandidate(stack, plan.candidate)}
                busy={busyChoices.has(stack.key)}
                onChoice={(updates) => void changeChoice(stack.key, updates)}
                now={now}
              />
            ))}
          </ul>
        )}
      </Section>

      <Card as="div" padding="none">
        <Collapsible summary={<Summary title="resets.how.title" hint="resets.how.hint" />}>
          <HowItWorks settings={settings} />
        </Collapsible>
        <Collapsible
          summary={<Summary title="resets.settings.title" hint="resets.settings.hint" />}
          keepMounted
        >
          <ResetSettingsForm settings={settings} onSave={putSettings} busy={savingSettings} />
        </Collapsible>
      </Card>

      <ResetHistory history={overview.history} now={now} />
    </div>
  );
}

function Summary({ title, hint }: { title: string; hint: string }) {
  const { t } = useTranslation();
  return (
    <>
      <span>{t(title)}</span> <span className={styles.hint}>{t(hint)}</span>
    </>
  );
}

const PLAN_TONE: Partial<Record<NonNullable<ResetPlan['state']>, Tone>> = {
  idle: 'ok',
  ready: 'warning',
  in_flight: 'warning',
  paused: 'danger',
};

/** What taproot is doing now: the plan's state and the server's sentence. */
function PlanStatus({ plan }: { plan: ResetPlan }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  return (
    <div className={styles.plan} role="status">
      <span className="pg-sr-only">{t('resets.plan_label')}: </span>
      {plan.state && (
        <StatusLabel look="pill" tone={PLAN_TONE[plan.state] ?? 'neutral'}>
          {t(`resets.plan_state.${plan.state}`)}
        </StatusLabel>
      )}
      <span>{plan.line ? mask(plan.line) : t('resets.plan_empty')}</span>
    </div>
  );
}
