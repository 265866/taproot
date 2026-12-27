import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, FormField, StatusLabel, Switch, TextField, type Tone } from 'pergola';
import { useFocusOnArrival } from '@/hooks/useFocusOnArrival';
import { orLost } from '@/features/authFiles/answers';
import { taprootApi, type TaprootSettingsUpdate } from '@/services/api/taproot';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { alertsForm, alertsUpdate, type AlertsSettings } from './model/alertsForm';
import { ChangedMeanwhile, UnclearAnswer } from './answers';
import { SectionCard } from './SectionCard';
import { useDraft, useUnsavedSection } from './useDraft';
import { useLeftPage } from './useLeftPage';
import styles from './TaprootSettingsPage.module.scss';

type Busy = 'save' | 'clear' | 'test' | null;

const alertsState = (settings: AlertsSettings): { tone: Tone; key: string } => {
  if (settings.webhookInvalid) return { tone: 'danger', key: 'state_invalid' };
  if (settings.active) return { tone: 'ok', key: 'state_active' };
  if (settings.webhookSet) return { tone: 'warning', key: 'state_off' };
  return { tone: 'neutral', key: 'state_none' };
};

/**
 * Discord alerts: set, replace, or clear the webhook, switch alerts off, and send a test. The
 * saved webhook is shown only by its last characters.
 */
export function AlertsSection({
  settings,
  save,
  focused = false,
}: {
  settings: AlertsSettings;
  save: (update: TaprootSettingsUpdate) => Promise<void>;
  /** The page was opened for alerts (`?section=alerts`): scroll here and focus the heading. */
  focused?: boolean;
}) {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLSpanElement>(null);
  useFocusOnArrival(headingRef, focused);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { form, set, reset, begin, settle, fail } = useDraft(alertsForm(settings));
  // Which webhook the typed one replaces: the one that was here as somebody began to type. Null once
  // the page has said that it is another one now.
  const saved = `${settings.webhookSet} ${settings.webhookHint}`;
  const replaces = useRef<string | null>(saved);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState('');
  const left = useLeftPage();

  const dirty = form.webhook.trim() !== '' || form.enabled !== settings.enabled;
  useUnsavedSection('alerts', dirty);
  // With no webhook nothing can be sent, so the switch reads off whatever taproot.yaml says.
  const hasWebhook = settings.webhookSet || form.webhook.trim() !== '';
  const title = t('taproot_settings.alerts.title');
  const state = alertsState(settings);

  const run = async (kind: Exclude<Busy, null>, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError('');
    try {
      await action();
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setError(message);
      if (left.current) showNotification(`${title}: ${message}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || busy) return;
    const result = alertsUpdate(form, settings);
    if (!result.ok) {
      setError(t(`taproot_settings.errors.${result.error}`));
      return;
    }
    if (result.update.discordWebhook && replaces.current !== null && replaces.current !== saved) {
      replaces.current = null;
      setError(new ChangedMeanwhile(t).message);
      return;
    }
    void run('save', async () => {
      begin();
      try {
        await save({ alerts: result.update });
      } catch (err: unknown) {
        fail();
        if (err instanceof ChangedMeanwhile) replaces.current = null;
        throw err;
      }
      settle();
      showNotification(t('taproot_settings.saved', { section: title }), 'success');
    });
  };

  const clear = () =>
    void run('clear', async () => {
      await save({ alerts: { discordWebhook: '' } });
      showNotification(t('taproot_settings.alerts.cleared'), 'success');
    });

  const sendTest = () =>
    void run('test', async () => {
      const answer = await orLost(taprootApi.testAlert());
      if (answer?.sent !== true) throw new UnclearAnswer(t);
      showNotification(t('taproot_settings.alerts.test_sent'), 'success');
    });

  return (
    <SectionCard
      title={title}
      titleRef={focused ? headingRef : undefined}
      description={t('taproot_settings.alerts.description')}
      error={error}
      saving={busy === 'save'}
      blocked={{ reset: !dirty || busy !== null, save: !dirty || busy !== null }}
      onReset={() => {
        setError('');
        reset();
      }}
      onSubmit={submit}
      actions={
        settings.webhookSet ? (
          <>
            <Button
              size="sm"
              busy={busy === 'test'}
              disabled={busy !== null || settings.webhookInvalid}
              onClick={sendTest}
            >
              {t('taproot_settings.alerts.send_test')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              busy={busy === 'clear'}
              disabled={busy !== null}
              onClick={clear}
            >
              {t('taproot_settings.alerts.clear')}
            </Button>
          </>
        ) : null
      }
    >
      <div className={styles.status} role="status">
        <StatusLabel tone={state.tone}>{t(`taproot_settings.alerts.${state.key}`)}</StatusLabel>
        {settings.webhookSet && (
          <span className={styles.hint}>
            {t('taproot_settings.alerts.webhook_set', { hint: settings.webhookHint })}
          </span>
        )}
      </div>
      {settings.webhookInvalid && (
        <Callout tone="danger">{t('taproot_settings.alerts.webhook_invalid')}</Callout>
      )}
      <FormField
        label={t(
          settings.webhookSet
            ? 'taproot_settings.alerts.replace_label'
            : 'taproot_settings.alerts.webhook_label'
        )}
        hint={t('taproot_settings.alerts.webhook_hint')}
      >
        <TextField
          type="password"
          value={form.webhook}
          onValueChange={(webhook) => {
            if (!form.webhook) replaces.current = saved;
            set({ webhook });
          }}
          placeholder="https://discord.com/api/webhooks/…"
          autoComplete="off"
          spellCheck={false}
        />
      </FormField>
      <Switch
        size="sm"
        checked={form.enabled && hasWebhook}
        onChange={(enabled) => set({ enabled })}
        label={t('taproot_settings.alerts.enabled')}
        lockedReason={hasWebhook ? undefined : t('taproot_settings.alerts.state_none')}
      />
    </SectionCard>
  );
}
