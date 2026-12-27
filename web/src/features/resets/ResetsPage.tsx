import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, EmptyState, Page, Tabs } from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import { outcomeFromError, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { usePageFreshness } from '@/hooks/usePageFreshness';
import { POLL_INTERVAL_MS } from '@/utils/pollWhileVisible';
import { ClaudeResetsTab } from './components/ClaudeResetsTab';
import { selectedProvider } from './model';
import { usePoolForecast } from './usePoolForecast';
import { useResetsData } from './useResetsData';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

/**
 * Automatic use of reset grants (`#/resets`): one tab per provider the server reports, each with
 * its mode, plan, accounts and their grants, settings, and history.
 */
export function ResetsPage() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const frame = usePageFrame();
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
    <Page
      {...frame}
      notice={
        loadFailure && (
          <Callout
            tone="danger"
            action={
              <Button size="sm" onClick={() => void data.load()}>
                {t('console.retry')}
              </Button>
            }
          >
            {loadFailure}
          </Callout>
        )
      }
    >
      {!data.data ? (
        !data.error && (
          <div role="status">
            <EmptyState look="line" kind="not-loaded" title={t('resets.loading')} />
          </div>
        )
      ) : providers.length === 0 || !active ? (
        <EmptyState look="line" title={t('resets.no_providers')} />
      ) : (
        <Tabs
          label={t('resets.providers_label')}
          tabs={providers.map(({ provider }) => ({
            id: provider,
            label: providerLabel(t, provider),
          }))}
          current={active.provider}
          onChange={setChosen}
        >
          {active.provider === 'claude' ? (
            <ClaudeResetsTab
              overview={data.data}
              provider={active}
              data={data}
              forecast={forecast}
            />
          ) : (
            <EmptyState
              look="line"
              title={t('resets.provider_unsupported', {
                provider: providerLabel(t, active.provider),
              })}
            />
          )}
        </Tabs>
      )}
    </Page>
  );
}

function providerLabel(t: ReturnType<typeof useTranslation>['t'], provider: string) {
  return t(`resets.provider.${provider}`, {
    defaultValue: provider.charAt(0).toUpperCase() + provider.slice(1),
  });
}
