import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  EmptyState,
  ErrorState,
  IconArrowLeft,
  IconButton,
  isLayerOpen,
  MetaRow,
  Page,
  Section,
  Spinner,
} from 'pergola';
import { UnclearAnswer, writeNotice } from '@/features/authFiles/answers';
import { usePageFrame } from '@/components/layout/pageFrame';
import { notifyOAuthRulesChanged } from '@/features/authFiles/authFilesEvents';
import { OAuthEditorProviderCard } from '@/features/authFiles/components/OAuthEditorProviderCard';
import {
  ExcludedModelsPicker,
  normalizeExcludedRules,
  type ExcludedModelsCatalogState,
} from '@/components/excludedModels';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { ROUTES } from '@/router/routes';
import { useAuthStore, useNotificationStore } from '@/stores';
import { writeExclusions } from '@/features/authFiles/writeRules';
import { authFilesApi } from '@/services/api';
import { buildOAuthProviderOptions, normalizeProviderKey } from '@/features/authFiles/constants';
import {
  getStringSetSignature,
  isEditorBackEscape,
  isOAuthEditorDirty,
} from '@/features/authFiles/oauthEditorState';
import type { AuthFileItem, OAuthModelAliasEntry } from '@/types';
import { getErrorMessage } from '@/utils/helpers';
import styles from '@/features/authFiles/components/OAuthEditor.module.scss';

type AuthFileModelItem = { id: string; display_name?: string; type?: string; owned_by?: string };

const MODELS_LABEL_ID = 'oauth-excluded-models-label';

type LocationState = { fromRouting?: boolean } | null;

export function AuthFilesOAuthExcludedEditPage() {
  const { t } = useTranslation();
  const frame = usePageFrame();
  const navigate = useNavigate();
  const location = useLocation();
  const { showConfirmation, showNotification } = useNotificationStore();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const disableControls = connectionStatus !== 'connected';

  const [searchParams, setSearchParams] = useSearchParams();
  const providerFromParams = searchParams.get('provider') ?? '';
  const [initialProviderKey] = useState(() => normalizeProviderKey(providerFromParams));

  const [provider, setProvider] = useState(providerFromParams);
  const [files, setFiles] = useState<AuthFileItem[]>([]);
  const [excluded, setExcluded] = useState<Record<string, string[]>>({});
  const [modelAlias, setModelAlias] = useState<Record<string, OAuthModelAliasEntry[]>>({});
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialLoadError, setInitialLoadError] = useState<string | null>(null);
  const [baselineReady, setBaselineReady] = useState(false);
  const [excludedUnsupported, setExcludedUnsupported] = useState(false);
  const loadRequestRef = useRef(0);

  const [selectedModels, setSelectedModels] = useState<Set<string>>(new Set());
  const [modelsList, setModelsList] = useState<AuthFileModelItem[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<'unsupported' | null>(null);
  const [saving, setSaving] = useState(false);
  /** What somebody else has saved for a provider since this page read it. */
  const [changed, setChanged] = useState<{ provider: string; now: string[] } | null>(null);

  useEffect(() => {
    setProvider(providerFromParams);
  }, [providerFromParams]);

  const providerOptions = useMemo(() => {
    const extraProviders = new Set<string>();
    Object.keys(excluded).forEach((value) => extraProviders.add(value));
    Object.keys(modelAlias).forEach((value) => extraProviders.add(value));
    files.forEach((file) => {
      if (typeof file.type === 'string') {
        extraProviders.add(file.type);
      }
      if (typeof file.provider === 'string') {
        extraProviders.add(file.provider);
      }
    });

    return buildOAuthProviderOptions(extraProviders);
  }, [excluded, files, modelAlias]);

  const resolvedProviderKey = useMemo(() => normalizeProviderKey(provider), [provider]);
  const isEditing = useMemo(() => {
    if (!resolvedProviderKey) return false;
    return Object.prototype.hasOwnProperty.call(excluded, resolvedProviderKey);
  }, [excluded, resolvedProviderKey]);
  const baselineModelsSignature = useMemo(
    () => getStringSetSignature(normalizeExcludedRules(excluded[resolvedProviderKey] ?? [])),
    [excluded, resolvedProviderKey]
  );
  /** 规则集就是选中集本身——「待添加的自定义规则」随 Add 按钮一起消失了。 */
  const effectiveRules = useMemo(() => normalizeExcludedRules(selectedModels), [selectedModels]);
  const effectiveRulesSignature = useMemo(
    () => getStringSetSignature(effectiveRules),
    [effectiveRules]
  );
  const theirs = changed?.provider === resolvedProviderKey ? changed.now : null;
  const contentDirty = baselineModelsSignature !== effectiveRulesSignature;
  const candidates = useMemo(
    () => modelsList.map((model) => ({ id: model.id, displayName: model.display_name })),
    [modelsList]
  );
  const catalogState: ExcludedModelsCatalogState = modelsLoading
    ? 'loading'
    : modelsError === 'unsupported'
      ? 'unavailable'
      : 'ready';
  const isDirty = isOAuthEditorDirty(
    initialProviderKey,
    provider,
    baselineModelsSignature,
    effectiveRulesSignature
  );
  const unsavedChangesDialog = useMemo(
    () => ({
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
    }),
    [t]
  );
  const { leaveAfterSave, allowNavigationTo } = useUnsavedChangesGuard({
    shouldBlock: isDirty,
    dialog: unsavedChangesDialog,
  });

  const title = useMemo(() => {
    if (isEditing) {
      return t('oauth_excluded.edit_title', { provider: provider.trim() || resolvedProviderKey });
    }
    return t('oauth_excluded.add_title');
  }, [isEditing, provider, resolvedProviderKey, t]);

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromRouting) {
      navigate(-1);
      return;
    }
    navigate(ROUTES.routing, { replace: true });
  }, [location.state, navigate]);

  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditorBackEscape(event, isLayerOpen())) {
        handleBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleBack]);

  const loadInitialData = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    setInitialLoading(true);
    setInitialLoadError(null);
    setBaselineReady(false);
    setExcludedUnsupported(false);

    try {
      const [filesResult, excludedResult, aliasResult] = await Promise.allSettled([
        authFilesApi.list(),
        authFilesApi.getOauthExcludedModels(),
        authFilesApi.getOauthModelAlias(),
      ]);

      if (requestId !== loadRequestRef.current) return;

      if (filesResult.status === 'fulfilled') {
        setFiles(filesResult.value?.files ?? []);
      }

      if (aliasResult.status === 'fulfilled') {
        setModelAlias(aliasResult.value ?? {});
      }

      if (excludedResult.status === 'fulfilled') {
        setExcluded(excludedResult.value ?? {});
        setBaselineReady(true);
        return;
      }

      const err = excludedResult.reason;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? (err as { status?: unknown }).status
          : undefined;

      if (status === 404) {
        setExcludedUnsupported(true);
        return;
      }
      setInitialLoadError(getErrorMessage(err));
    } catch (err: unknown) {
      if (requestId === loadRequestRef.current) {
        setInitialLoadError(getErrorMessage(err));
      }
    } finally {
      if (requestId === loadRequestRef.current) {
        setInitialLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
    return () => {
      loadRequestRef.current += 1;
    };
  }, [loadInitialData]);

  useEffect(() => {
    if (!resolvedProviderKey) {
      setSelectedModels(new Set());
      return;
    }
    const existing = excluded[resolvedProviderKey] ?? [];
    setSelectedModels(new Set(normalizeExcludedRules(existing)));
  }, [excluded, resolvedProviderKey]);

  useEffect(() => {
    if (!resolvedProviderKey || excludedUnsupported) {
      setModelsList([]);
      setModelsError(null);
      setModelsLoading(false);
      return;
    }

    let cancelled = false;
    setModelsList([]);
    setModelsLoading(true);
    setModelsError(null);

    authFilesApi
      .getModelDefinitions(resolvedProviderKey)
      .then((models) => {
        if (cancelled) return;
        setModelsList(models);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status =
          typeof err === 'object' && err !== null && 'status' in err
            ? (err as { status?: unknown }).status
            : undefined;

        if (status === 400 || status === 404) {
          setModelsList([]);
          setModelsError('unsupported');
          return;
        }

        const errorMessage = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.load_failed')}: ${errorMessage}`, 'error');
      })
      .finally(() => {
        if (cancelled) return;
        setModelsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [excludedUnsupported, resolvedProviderKey, showNotification, t]);

  const applyProviderChange = useCallback(
    (value: string) => {
      setProvider(value);
      const next = new URLSearchParams(searchParams);
      const trimmed = value.trim();
      if (trimmed) {
        next.set('provider', trimmed);
      } else {
        next.delete('provider');
      }
      const nextSearch = next.toString();
      allowNavigationTo(
        `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${location.hash}`
      );
      setSearchParams(next, { replace: true });
    },
    [allowNavigationTo, location.hash, location.pathname, searchParams, setSearchParams]
  );

  const updateProvider = useCallback(
    (value: string) => {
      if (!contentDirty || normalizeProviderKey(value) === resolvedProviderKey) {
        applyProviderChange(value);
        return;
      }
      showConfirmation({
        ...unsavedChangesDialog,
        variant: 'danger',
        onConfirm: () => applyProviderChange(value),
      });
    },
    [applyProviderChange, contentDirty, resolvedProviderKey, showConfirmation, unsavedChangesDialog]
  );

  const handleRulesChange = useCallback((next: string[]) => {
    setSelectedModels(new Set(next));
  }, []);

  const handleSave = useCallback(async () => {
    const normalizedProvider = normalizeProviderKey(provider);
    if (!normalizedProvider) {
      showNotification(t('oauth_excluded.provider_required'), 'error');
      return;
    }

    setSaving(true);
    try {
      const outcome = await writeExclusions(
        normalizedProvider,
        theirs ?? excluded[normalizedProvider] ?? [],
        effectiveRules
      );
      if (outcome.status === 'changed') {
        setChanged({ provider: normalizedProvider, now: outcome.now });
        showNotification(t('taproot_settings.changed_meanwhile'), 'warning');
        return;
      }
      if (outcome.status === 'unconfirmed') throw new UnclearAnswer(t);
      showNotification(t('oauth_excluded.save_success'), 'success');
      leaveAfterSave(handleBack);
    } catch (err: unknown) {
      showNotification(
        ...writeNotice(err, (message) => `${t('oauth_excluded.save_failed')}: ${message}`)
      );
    } finally {
      setSaving(false);
      notifyOAuthRulesChanged();
    }
  }, [effectiveRules, excluded, handleBack, leaveAfterSave, provider, showNotification, t, theirs]);

  const canSave =
    !disableControls &&
    !saving &&
    baselineReady &&
    !excludedUnsupported &&
    initialLoadError === null;

  return (
    <div className={styles.swipe} ref={swipeRef}>
      <Page
        {...frame}
        heading={title}
        meta={
          <MetaRow>
            {t('oauth_excluded.title')}
            {t('oauth_excluded.editor_description')}
          </MetaRow>
        }
        stripEnd={
          <>
            <IconButton
              size="sm"
              variant="secondary"
              icon={<IconArrowLeft size={14} />}
              label={t('common.back')}
              onClick={handleBack}
            />
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleSave()}
              busy={saving}
              disabled={!canSave}
            >
              {t('oauth_excluded.save')}
            </Button>
          </>
        }
      >
        {initialLoading ? (
          <div className={styles.loading} role="status">
            <Spinner label={t('common.loading')} />
          </div>
        ) : excludedUnsupported ? (
          <EmptyState title={t('oauth_excluded.upgrade_required_title')}>
            {t('oauth_excluded.upgrade_required_desc')}
          </EmptyState>
        ) : initialLoadError !== null ? (
          <ErrorState
            title={t('notification.refresh_failed')}
            error={initialLoadError || undefined}
            action={
              <Button size="sm" onClick={() => void loadInitialData()}>
                {t('common.refresh')}
              </Button>
            }
          />
        ) : (
          <>
            <OAuthEditorProviderCard
              provider={provider}
              options={providerOptions}
              onChange={updateProvider}
              disabled={disableControls || saving}
              translationPrefix="oauth_excluded"
            />

            {theirs && (
              <Callout tone="warning" announce="soon">
                {t('taproot_settings.changed_by_others', { values: theirs.join(', ') || '—' })}
              </Callout>
            )}

            <Section
              title={<span id={MODELS_LABEL_ID}>{t('oauth_excluded.models_label')}</span>}
              caption={t('oauth_excluded.models_hint')}
              action={
                resolvedProviderKey ? (
                  <span className={styles.count}>
                    {t('excluded_models.trigger_summary_rules', { n: effectiveRules.length })}
                  </span>
                ) : undefined
              }
              frame="padded"
            >
              {resolvedProviderKey ? (
                <ExcludedModelsPicker
                  value={effectiveRules}
                  onChange={handleRulesChange}
                  candidates={candidates}
                  catalogState={catalogState}
                  disabled={disableControls || saving}
                  labelledBy={MODELS_LABEL_ID}
                />
              ) : (
                <EmptyState look="line" title={t('oauth_excluded.provider_required')} />
              )}
            </Section>
          </>
        )}
      </Page>
    </div>
  );
}
