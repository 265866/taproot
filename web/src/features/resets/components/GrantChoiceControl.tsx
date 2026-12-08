import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import {
  RESET_CHOICE_MODES,
  RESET_UNTIL_CHOICES,
  untilFromChoice,
  type ResetChoiceMode,
  type ResetChoiceUpdate,
  type ResetGrant,
} from '@/services/api/resets';
import { formatWhen, untilPassed } from '../model';
import styles from '../ResetsPage.module.scss';

interface GrantChoiceControlProps {
  authIndex: string;
  grant: ResetGrant;
  /** The grant's name for accessible labels, already masked. */
  name: string;
  /** The account's name for accessible labels, already masked. */
  accountName: string;
  busy: boolean;
  onChoice: (update: ResetChoiceUpdate) => void;
  now: number;
}

const CURRENT = 'current';

/**
 * Hold or Use when out for one grant, with how long Use when out lasts, and a way back to the
 * kind's default.
 */
export function GrantChoiceControl({
  authIndex,
  grant,
  name,
  accountName,
  busy,
  onChoice,
  now,
}: GrantChoiceControlProps) {
  const { t } = useTranslation();
  const choice = grant.choice;
  if (!choice) return <span className={styles.blocked}>{t('resets.choice.unknown')}</span>;

  const send = (mode: ResetChoiceUpdate['mode'], until: string | null) => {
    if (!busy) onChoice({ authIndex, grantId: grant.id, mode, until });
  };
  const options = RESET_CHOICE_MODES.map((mode) => {
    const label = t(`resets.choice.${mode}`);
    return {
      value: mode,
      label:
        choice.default && choice.mode === mode
          ? `${label} ${t('resets.choice.default_suffix')}`
          : label,
    };
  });
  const until = formatWhen(choice.until, now);
  const passed = untilPassed(choice, now);
  const untilOptions = [
    ...(until
      ? [
          {
            value: CURRENT,
            label: passed
              ? t('resets.choice.until_passed', until)
              : t('resets.choice.until.current', until),
          },
        ]
      : []),
    ...RESET_UNTIL_CHOICES.map((value) => ({
      value,
      label: t(`resets.choice.until.${value}`),
    })),
  ];

  return (
    <div className={styles.choice} aria-busy={busy || undefined}>
      <SegmentedControl<ResetChoiceMode>
        options={options}
        value={choice.mode}
        onChange={(mode) => send(mode, null)}
        ariaLabel={t('resets.choice.label', { name, account: accountName })}
      />
      {choice.mode === 'use_when_out' && (
        <Select
          size="sm"
          fullWidth={false}
          className={styles.untilSelect}
          value={until ? CURRENT : 'none'}
          options={untilOptions}
          disabled={busy}
          ariaLabel={t('resets.choice.until_label', { name, account: accountName })}
          onChange={(value) => {
            const picked = RESET_UNTIL_CHOICES.find((option) => option === value);
            if (picked) send('use_when_out', untilFromChoice(picked, Date.now()));
          }}
        />
      )}
      {!choice.default && (
        <button
          type="button"
          className={styles.linkButton}
          disabled={busy}
          onClick={() => send('default', null)}
        >
          {t('resets.choice.reset')}
        </button>
      )}
    </div>
  );
}
