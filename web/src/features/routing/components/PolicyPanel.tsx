import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Section, SettingRow, Switch, TextField } from 'pergola';
import { ROUTING_STRATEGIES, type RoutingSettings, type RoutingStrategy } from '@/types/routing';
import { parseCount } from '../logic';
import { BlockedGroup } from './BlockedGroup';
import styles from '../RoutingPage.module.scss';

const strategyKey = (strategy: RoutingStrategy) => strategy.replace(/-/g, '_');

/** Commits each valid count as typed; an empty or invalid entry reverts when the field blurs. */
function CountInput({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    if (parseCount(text) !== value) setText(String(value));
  }
  return (
    <div className={styles.count}>
      <TextField
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        value={text}
        disabled={disabled}
        onValueChange={(typed) => {
          setText(typed);
          const next = parseCount(typed);
          if (next !== null && next !== value) onChange(next);
        }}
        onBlur={() => setText(String(value))}
      />
    </div>
  );
}

export interface PolicyPanelProps {
  settings: RoutingSettings;
  disabled?: boolean;
  onChange: (next: RoutingSettings) => void;
}

function StrategyMark({ strategy }: { strategy: RoutingStrategy }) {
  if (strategy === 'soonest-reset-first') {
    // A clock: the next reset decides.
    return (
      <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" focusable="false">
        <circle cx={9} cy={5} r={4} fill="none" stroke="currentColor" strokeWidth={1.2} />
        <path d="M9 2.8V5l1.6 1.2" fill="none" stroke="currentColor" strokeWidth={1.2} />
      </svg>
    );
  }
  // Three dots: even (round-robin), graded (weighted), first one filled (fill-first).
  const opacities =
    strategy === 'round-robin'
      ? [1, 1, 1]
      : strategy === 'weighted-round-robin'
        ? [1, 0.6, 0.3]
        : [1, 0.25, 0.25];
  return (
    <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" focusable="false">
      {opacities.map((opacity, index) => (
        <circle
          key={index}
          cx={3 + index * 6}
          cy={5}
          r={2.4}
          fill="currentColor"
          opacity={opacity}
        />
      ))}
    </svg>
  );
}

/** One name per line: four of them side by side would break by letter in so narrow a panel. */
function StrategyPicker({
  labelledBy,
  value,
  onChange,
}: {
  labelledBy: string;
  value: RoutingStrategy;
  onChange: (strategy: RoutingStrategy) => void;
}) {
  const { t } = useTranslation();
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const select = (index: number) => {
    const next = (index + ROUTING_STRATEGIES.length) % ROUTING_STRATEGIES.length;
    onChange(ROUTING_STRATEGIES[next]);
    optionRefs.current[next]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = ROUTING_STRATEGIES.indexOf(value);
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      select(current + 1);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      select(current - 1);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className={styles.strategies}
      onKeyDown={handleKeyDown}
    >
      {ROUTING_STRATEGIES.map((strategy, index) => (
        <button
          key={strategy}
          ref={(node) => {
            optionRefs.current[index] = node;
          }}
          type="button"
          role="radio"
          aria-checked={value === strategy}
          tabIndex={value === strategy ? 0 : -1}
          className={styles.strategy}
          onClick={() => onChange(strategy)}
        >
          <StrategyMark strategy={strategy} />
          {t(`routing.strategy_${strategyKey(strategy)}`)}
        </button>
      ))}
    </div>
  );
}

export function PolicyPanel({ settings, disabled = false, onChange }: PolicyPanelProps) {
  const { t } = useTranslation();
  const id = useId();
  const update = (patch: Partial<RoutingSettings>) => onChange({ ...settings, ...patch });

  return (
    <aside className={styles.policy}>
      <Section title={t('routing.policy_title')} caption={t('routing.policy_subtitle')}>
        <BlockedGroup blocked={disabled}>
          <div className={styles.policyPart}>
            <h3 id={`${id}-strategy`} className={styles.policyLabel}>
              {t('routing.strategy_label')}
            </h3>
            <StrategyPicker
              labelledBy={`${id}-strategy`}
              value={settings.strategy}
              onChange={(strategy) => update({ strategy })}
            />
            <p className={styles.policyHint}>
              {t(`routing.strategy_${strategyKey(settings.strategy)}_desc`)}
            </p>
          </div>

          <div className={styles.policyRow}>
            <SettingRow
              label={t('routing.affinity_label')}
              description={t('routing.affinity_desc')}
            >
              <Switch
                hideLabel
                label={t('routing.affinity_label')}
                checked={settings.sessionAffinity}
                onChange={(sessionAffinity) => update({ sessionAffinity })}
              />
            </SettingRow>
          </div>

          <div className={styles.policyRow}>
            <h3 className={styles.policyRowsLabel}>{t('routing.retry_label')}</h3>
            <SettingRow
              label={t('routing.request_retry')}
              description={t('routing.request_retry_desc')}
            >
              <CountInput
                value={settings.requestRetry}
                disabled={disabled}
                onChange={(requestRetry) => update({ requestRetry })}
              />
            </SettingRow>
            <SettingRow
              label={t('routing.max_retry_credentials')}
              description={t('routing.max_retry_credentials_desc')}
            >
              <CountInput
                value={settings.maxRetryCredentials}
                disabled={disabled}
                onChange={(maxRetryCredentials) => update({ maxRetryCredentials })}
              />
            </SettingRow>
          </div>
        </BlockedGroup>
      </Section>
    </aside>
  );
}
