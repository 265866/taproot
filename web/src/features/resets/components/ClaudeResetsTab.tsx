import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Collapsible } from '@/components/ui/Collapsible';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconRefreshCw } from '@/components/ui/icons';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useNow } from '@/hooks/useNow';
import { ledgerResetGrantSource } from '@/features/taproot-quota/live/providers/claude/resetGrantCache';
import {
  RESET_MODES,
  type ResetChoiceUpdate,
  type ResetMode,
  type ResetProvider,
  type ResetsOverview,
} from '@/services/api/resets';
import { TaprootApiError } from '@/services/api/taproot';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import type { ResetsData } from '../useResetsData';
import { AccountResets } from './AccountResets';
import { ResetHistory } from './ResetHistory';
import { ResetSettingsForm } from './ResetSettingsForm';
import styles from '../ResetsPage.module.scss';

interface ClaudeResetsTabProps {
  overview: ResetsOverview;
  provider: ResetProvider;
  data: ResetsData;
}

/** The Claude tab: mode, backstop, and refresh; the plan; each account; settings; history. */
export function ClaudeResetsTab({ overview, provider, data }: ClaudeResetsTabProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const now = useNow();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const [savingSettings, setSavingSettings] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyChoices, setBusyChoices] = useState<ReadonlySet<string>>(new Set());
  /** Bumped after Refresh grants, so the manual rows read Anthropic again too. */
  const [grantReads, setGrantReads] = useState(0);
  const { settings, plan } = overview;

  const notifyFailure = (error: unknown) =>
    showNotification(mask(t('resets.save_failed', { message: getErrorMessage(error) })), 'error');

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
      setGrantReads((value) => value + 1);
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

  const changeChoice = async (update: ResetChoiceUpdate) => {
    const key = `${update.authIndex}/${update.grantId}`;
    setBusyChoices((current) => new Set(current).add(key));
    try {
      await data.saveChoice(update);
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

  return (
    <>
      <section className={styles.controls} aria-label={t('resets.controls_label')}>
        <div className={styles.control}>
          <span className={styles.controlLabel} id="resets-mode-label">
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
                ariaLabelledBy="resets-mode-label"
              />
            </fieldset>
          ) : (
            <span className={styles.hint}>{t('resets.mode_unknown')}</span>
          )}
        </div>
        <div className={styles.control}>
          <ToggleSwitch
            checked={settings.backstop}
            disabled={savingSettings}
            onChange={(value) => void changeBackstop(value)}
            label={t('resets.backstop')}
            ariaDescribedBy="resets-backstop-hint"
          />
        </div>
        <Button
          variant="secondary"
          size="sm"
          className={styles.refresh}
          loading={refreshing}
          onClick={() => void refreshGrants()}
        >
          <IconRefreshCw size={14} /> {refreshing ? t('resets.refreshing') : t('resets.refresh')}
        </Button>
      </section>
      <p className={styles.hint}>
        {settings.mode ? `${t(`resets.mode_hint.${settings.mode}`)} ` : ''}
        <span id="resets-backstop-hint">{t('resets.backstop_hint')}</span>{' '}
        {t('resets.choice_legend')}
      </p>

      <p className={styles.plan}>
        <span className="visually-hidden">{t('resets.plan_label')}: </span>
        {plan.state && (
          <span
            className={[
              styles.tag,
              plan.state === 'ready' || plan.state === 'in_flight' ? styles.tagWarning : '',
              plan.state === 'paused' ? styles.tagDanger : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {t(`resets.plan_state.${plan.state}`)}
          </span>
        )}
        <span>{plan.line ? mask(plan.line) : t('resets.plan_empty')}</span>
        {provider.burnPerHour !== null && (
          <span className={styles.hint}>
            {t('resets.burn', { value: provider.burnPerHour.toFixed(2) })}
          </span>
        )}
      </p>

      {provider.accounts.map((account) => (
        <AccountResets
          key={account.authIndex}
          account={account}
          files={data.files}
          candidate={
            plan.candidate?.authIndex === account.authIndex ? plan.candidate.grantId : null
          }
          busyChoices={busyChoices}
          onChoice={(update) => void changeChoice(update)}
          onRedeemed={() => void data.load()}
          grantReads={grantReads}
          now={now}
        />
      ))}

      <Collapsible label={t('resets.settings.title')} hint={t('resets.settings.hint')}>
        <ResetSettingsForm settings={settings} onSave={putSettings} busy={savingSettings} />
      </Collapsible>

      <ResetHistory history={overview.history} now={now} />
    </>
  );
}
