import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useEmailMask } from '@/hooks/useEmailMask';
import { outcomeFromError, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { usePageFreshness } from '@/hooks/usePageFreshness';
import type { ResetProvider } from '@/services/api/resets';
import { POLL_INTERVAL_MS } from '@/utils/pollWhileVisible';
import { ClaudeResetsTab } from './components/ClaudeResetsTab';
import { selectedProvider } from './model';
import { usePoolForecast } from './usePoolForecast';
import { useResetsData } from './useResetsData';
import styles from './ResetsPage.module.scss';

/**
 * Automatic use of reset grants (`#/resets`): one tab per provider the server reports, each with
 * its mode, plan, accounts and their grants, settings, and history.
 */
export function ResetsPage() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const data = useResetsData();
  const [chosen, setChosen] = useState<string | null>(null);

  const providers = data.data?.providers ?? [];
  const active = selectedProvider(providers, chosen);
  const { forecast, reload: reloadForecast } = usePoolForecast(active?.provider);
  const { refresh: refreshResets } = data;
  const refresh = useCallback(async () => {
    const [outcome, forecastError] = await Promise.all([refreshResets(), reloadForecast()]);
    return outcome.status === 'ok' ? outcomeFromError(forecastError) : outcome;
  }, [refreshResets, reloadForecast]);

  useHeaderRefresh(refresh, data.connected);
  usePageFreshness(data.updatedAt, POLL_INTERVAL_MS);

  const loadFailure = data.error ? mask(t('resets.load_failed', { message: data.error })) : null;

  return (
    <div className={styles.page}>
      <h1 className="visually-hidden">{t('nav.resets')}</h1>
      {loadFailure && (
        <div className="error-box" role="alert">
          <span>{loadFailure}</span>{' '}
          <Button variant="secondary" size="sm" onClick={() => void data.load()}>
            {t('console.retry')}
          </Button>
        </div>
      )}
      {!data.data ? (
        !data.error && (
          <p className={styles.hint} role="status">
            {t('resets.loading')}
          </p>
        )
      ) : providers.length === 0 || !active ? (
        <p className={styles.hint}>{t('resets.no_providers')}</p>
      ) : (
        <>
          <ProviderTabs providers={providers} active={active.provider} onSelect={setChosen} />
          <div
            id={`resets-panel-${active.provider}`}
            role="tabpanel"
            aria-labelledby={`resets-tab-${active.provider}`}
            className={styles.panel}
          >
            {active.provider === 'claude' ? (
              <ClaudeResetsTab
                overview={data.data}
                provider={active}
                data={data}
                forecast={forecast}
              />
            ) : (
              <p className={styles.hint}>
                {t('resets.provider_unsupported', { provider: providerLabel(t, active.provider) })}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function providerLabel(t: ReturnType<typeof useTranslation>['t'], provider: string) {
  return t(`resets.provider.${provider}`, {
    defaultValue: provider.charAt(0).toUpperCase() + provider.slice(1),
  });
}

/** The provider tabs, as an ARIA tab list: the arrow keys, Home, and End move and select. */
function ProviderTabs({
  providers,
  active,
  onSelect,
}: {
  providers: ResetProvider[];
  active: string;
  onSelect: (provider: string) => void;
}) {
  const { t } = useTranslation();
  const refs = useRef(new Map<string, HTMLButtonElement | null>());
  const index = Math.max(
    0,
    providers.findIndex((p) => p.provider === active)
  );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = providers.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % providers.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + providers.length) % providers.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    const provider = providers[next].provider;
    onSelect(provider);
    refs.current.get(provider)?.focus();
  };
  return (
    <div
      className={styles.tabs}
      role="tablist"
      aria-label={t('resets.providers_label')}
      onKeyDown={onKeyDown}
    >
      {providers.map(({ provider }) => {
        const selected = provider === active;
        return (
          <button
            key={provider}
            ref={(node) => {
              refs.current.set(provider, node);
            }}
            type="button"
            role="tab"
            id={`resets-tab-${provider}`}
            aria-selected={selected}
            aria-controls={`resets-panel-${provider}`}
            tabIndex={selected ? 0 : -1}
            className={selected ? `${styles.tab} ${styles.tabActive}` : styles.tab}
            onClick={() => onSelect(provider)}
          >
            {providerLabel(t, provider)}
          </button>
        );
      })}
    </div>
  );
}
