import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ResetSettings, ResetSettingsUpdate } from '@/services/api/resets';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { SETTINGS_LIMITS, settingsDraft, settingsUpdate, type SettingsDraft } from '../model';
import styles from '../ResetsPage.module.scss';

interface ResetSettingsFormProps {
  settings: ResetSettings;
  onSave: (update: ResetSettingsUpdate) => Promise<ResetSettings>;
  /** A settings save is running, from this form or another control; Save waits for it. */
  busy: boolean;
}

const FIELDS: { field: keyof SettingsDraft; label: string; hint: string }[] = [
  { field: 'marginMinutes', label: 'margin', hint: 'margin_hint' },
  { field: 'leadMinutes', label: 'lead', hint: 'lead_hint' },
  { field: 'minRefillPercent', label: 'min_refill', hint: 'min_refill_hint' },
  { field: 'dailyCap', label: 'daily_cap', hint: 'daily_cap_hint' },
];

/**
 * The Advanced settings. The draft starts from the saved settings and, once edited, stays as typed
 * through the page's polls; Save sends only the fields that changed.
 */
export function ResetSettingsForm({ settings, onSave, busy }: ResetSettingsFormProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [edited, setEdited] = useState<SettingsDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<keyof SettingsDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const draft = edited ?? settingsDraft(settings);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || saving) return;
    const result = settingsUpdate(settings, draft);
    if ('invalid' in result) {
      setInvalid(result.invalid);
      setError(t(`resets.settings.invalid.${result.invalid}`));
      return;
    }
    setInvalid(null);
    if (Object.keys(result.update).length === 0) {
      setEdited(null);
      setError(null);
      showNotification(t('resets.settings.no_changes'), 'info');
      return;
    }
    setSaving(true);
    try {
      await onSave(result.update);
      setEdited(null);
      setError(null);
      showNotification(t('resets.settings.saved'), 'success');
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <div className={styles.settings}>
        {FIELDS.map(({ field, label, hint }) => {
          const id = `resets-setting-${field}`;
          const limits = SETTINGS_LIMITS[field];
          return (
            <div key={field} className={styles.field}>
              <label htmlFor={id}>{t(`resets.settings.${label}`)}</label>
              <input
                id={id}
                className={`input ${styles.fieldInput}`}
                type="number"
                inputMode="decimal"
                min={limits.min}
                max={limits.max}
                step={limits.integer ? 1 : 'any'}
                value={draft[field]}
                aria-invalid={invalid === field || undefined}
                aria-describedby={`${id}-hint`}
                onChange={(event) => setEdited({ ...draft, [field]: event.target.value })}
              />
              <span id={`${id}-hint`} className={styles.hint}>
                {t(`resets.settings.${hint}`)}
              </span>
            </div>
          );
        })}
      </div>
      <div className={styles.settingsActions}>
        <Button type="submit" size="sm" loading={saving} disabled={busy}>
          {t('resets.settings.save')}
        </Button>
        {error && (
          <p className={styles.formError} role="alert">
            {mask(error)}
          </p>
        )}
      </div>
    </form>
  );
}
