import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  EmptyState,
  ErrorState,
  List,
  ListRow,
  Page,
  Section,
  StatTile,
  StatTiles,
  StatusLabel,
  Switch,
} from 'pergola';
import { IconBookOpen, IconCode, IconGithub } from '@/components/ui/icons';
import { usePageFrame } from '@/components/layout/pageFrame';
import {
  useAuthStore,
  useConfigStore,
  useNotificationStore,
  useModelsStore,
  useThemeStore,
} from '@/stores';
import { UnclearAnswer } from '@/features/taproot-settings/answers';
import { writeRecording } from '@/features/taproot-settings/recording';
import { useApiKeysForModels } from '@/hooks/useApiKeysForModels';
import { outcomeFromError, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { getErrorMessage } from '@/utils/helpers';
import { formatDateTimeValue } from '@/utils/format';
import { classifyModels } from '@/utils/models';
import { TaprootMark } from '@/components/common/TaprootMark';
import iconGemini from '@/assets/icons/gemini.svg';
import iconClaude from '@/assets/icons/claude.svg';
import iconMeta from '@/assets/icons/meta.svg';
import iconOpenaiLight from '@/assets/icons/openai-light.svg';
import iconOpenaiDark from '@/assets/icons/openai-dark.svg';
import iconQwen from '@/assets/icons/qwen.svg';
import iconKimiLight from '@/assets/icons/kimi-light.svg';
import iconKimiDark from '@/assets/icons/kimi-dark.svg';
import iconGlm from '@/assets/icons/glm.svg';
import iconGrok from '@/assets/icons/grok.svg';
import iconGrokDark from '@/assets/icons/grok-dark.svg';
import iconDeepseek from '@/assets/icons/deepseek.svg';
import iconMinimax from '@/assets/icons/minimax.svg';
import iconXiaomi from '@/assets/icons/xiaomi.svg';
import iconStepfun from '@/assets/icons/stepfun.svg';
import iconStepfunDark from '@/assets/icons/stepfun-dark.svg';
import styles from './SystemPage.module.scss';

const MODEL_CATEGORY_ICONS: Record<string, string | { light: string; dark: string }> = {
  gpt: { light: iconOpenaiLight, dark: iconOpenaiDark },
  claude: iconClaude,
  meta: iconMeta,
  gemini: iconGemini,
  qwen: iconQwen,
  kimi: { light: iconKimiDark, dark: iconKimiLight },
  glm: iconGlm,
  grok: { light: iconGrok, dark: iconGrokDark },
  deepseek: iconDeepseek,
  minimax: iconMinimax,
  xiaomi: iconXiaomi,
  stepfun: { light: iconStepfun, dark: iconStepfunDark },
};

const LINKS = [
  { key: 'main_repo', href: 'https://github.com/265866/taproot', icon: IconGithub },
  { key: 'webui_repo', href: 'https://github.com/router-for-me/CLIProxyAPI', icon: IconCode },
  { key: 'docs', href: 'https://help.router-for.me/', icon: IconBookOpen },
];

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

export function SystemPage() {
  const { t, i18n } = useTranslation();
  const frame = usePageFrame();
  const { showNotification } = useNotificationStore();
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const auth = useAuthStore();
  const config = useConfigStore((state) => state.config);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const clearCache = useConfigStore((state) => state.clearCache);
  const updateConfigValue = useConfigStore((state) => state.updateConfigValue);

  const models = useModelsStore((state) => state.models);
  const modelsLoading = useModelsStore((state) => state.loading);
  const modelsError = useModelsStore((state) => state.error);
  const fetchModelsFromStore = useModelsStore((state) => state.fetchModels);

  const [modelStatus, setModelStatus] = useState<{
    tone: 'ok' | 'warning';
    message: string;
  }>();
  const [requestLogModalOpen, setRequestLogModalOpen] = useState(false);
  const [requestLogDraft, setRequestLogDraft] = useState(false);
  const [requestLogTouched, setRequestLogTouched] = useState(false);
  const [requestLogSaving, setRequestLogSaving] = useState(false);

  const versionTapCount = useRef(0);
  const versionTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const otherLabel = useMemo(
    () => (i18n.language?.toLowerCase().startsWith('zh') ? '其他' : 'Other'),
    [i18n.language]
  );
  const groupedModels = useMemo(() => classifyModels(models, { otherLabel }), [models, otherLabel]);
  const requestLogEnabled = config?.requestLog ?? false;
  const requestLogDirty = requestLogDraft !== requestLogEnabled;
  const canEditRequestLog = auth.connectionStatus === 'connected' && Boolean(config);

  const appVersion = __APP_VERSION__ || t('system_info.version_unknown');
  const apiVersion = auth.serverVersion || t('system_info.version_unknown');
  const buildTime = formatDateTimeValue(auth.serverBuildDate, i18n.language) || '—';

  const getIconForCategory = (categoryId: string): string | null => {
    const iconEntry = MODEL_CATEGORY_ICONS[categoryId];
    if (!iconEntry) return null;
    if (typeof iconEntry === 'string') return iconEntry;
    return resolvedTheme === 'dark' ? iconEntry.dark : iconEntry.light;
  };

  const resolveApiKeysForModels = useApiKeysForModels();

  /** Resolves to the failure's message, or null. The error box shows a failure. */
  const fetchModels = async ({ forceRefresh = false }: { forceRefresh?: boolean } = {}): Promise<
    string | null
  > => {
    if (auth.connectionStatus !== 'connected') {
      setModelStatus({
        tone: 'warning',
        message: t('notification.connection_required'),
      });
      return null;
    }

    if (!auth.apiBase) {
      showNotification(t('notification.connection_required'), 'warning');
      return null;
    }

    setModelStatus(undefined);
    try {
      const apiKeys = await resolveApiKeysForModels();
      const list = await fetchModelsFromStore(auth.apiBase, apiKeys[0], forceRefresh);
      setModelStatus(
        list.length > 0
          ? { tone: 'ok', message: t('system_info.models_count', { count: list.length }) }
          : undefined
      );
      return null;
    } catch (err: unknown) {
      setModelStatus(undefined);
      return getErrorMessage(err, t('system_info.models_error'));
    }
  };

  useHeaderRefresh(
    async () => outcomeFromError(await fetchModels({ forceRefresh: true })),
    auth.connectionStatus === 'connected'
  );

  const openRequestLogModal = useCallback(() => {
    setRequestLogTouched(false);
    setRequestLogDraft(requestLogEnabled);
    setRequestLogModalOpen(true);
  }, [requestLogEnabled]);

  const handleInfoVersionTap = useCallback(() => {
    versionTapCount.current += 1;
    if (versionTapTimer.current) {
      clearTimeout(versionTapTimer.current);
    }

    if (versionTapCount.current >= 7) {
      versionTapCount.current = 0;
      versionTapTimer.current = null;
      openRequestLogModal();
      return;
    }

    versionTapTimer.current = setTimeout(() => {
      versionTapCount.current = 0;
      versionTapTimer.current = null;
    }, 1500);
  }, [openRequestLogModal]);

  const handleRequestLogClose = useCallback(() => {
    setRequestLogModalOpen(false);
    setRequestLogTouched(false);
  }, []);

  const handleRequestLogSave = async () => {
    if (!canEditRequestLog || requestLogSaving) return;
    if (!requestLogDirty) {
      setRequestLogModalOpen(false);
      return;
    }

    const previous = requestLogEnabled;
    setRequestLogSaving(true);
    updateConfigValue('request-log', requestLogDraft);

    try {
      await writeRecording(requestLogDraft, t);
      clearCache('request-log');
      showNotification(t('notification.request_log_updated'), 'success');
      setRequestLogModalOpen(false);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : typeof error === 'string' ? error : '';
      // Without a clear answer the switch was read again, and shows what is saved.
      if (!(error instanceof UnclearAnswer)) updateConfigValue('request-log', previous);
      showNotification(
        `${t('notification.update_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setRequestLogSaving(false);
    }
  };

  useEffect(() => {
    fetchConfig().catch(() => {
      // ignore
    });
  }, [fetchConfig]);

  useEffect(() => {
    if (requestLogModalOpen && !requestLogTouched) {
      setRequestLogDraft(requestLogEnabled);
    }
  }, [requestLogModalOpen, requestLogTouched, requestLogEnabled]);

  useEffect(() => {
    return () => {
      if (versionTapTimer.current) {
        clearTimeout(versionTapTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    fetchModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.connectionStatus, auth.apiBase]);

  const connected = auth.connectionStatus === 'connected';

  return (
    <Page
      {...frame}
      heading={t('system_info.title')}
      icon={<TaprootMark className={styles.mark} />}
      meta={t('system_info.about_title')}
    >
      <StatTiles columns={3} label={t('system_info.title')}>
        <StatTile
          label={t('footer.version')}
          value={
            <button type="button" className={styles.tap} onClick={handleInfoVersionTap}>
              {appVersion}
            </button>
          }
        />
        <StatTile label={t('system_info.server_version')} value={apiVersion} />
        <StatTile label={t('footer.build_date')} value={buildTime} />
        <StatTile
          label={t('system_info.connection')}
          value={t(`common.${auth.connectionStatus}_status`)}
          tone={connected ? undefined : 'warning'}
          note={auth.apiBase || '-'}
        />
        <StatTile
          label={t('system_info.models_tile')}
          value={modelsError ? null : models.length.toLocaleString()}
          loading={modelsLoading}
          note={t(modelsError ? 'system_info.models_error' : 'system_info.models_tile_sub')}
        />
      </StatTiles>

      <Section
        title={t('system_info.quick_links_title')}
        caption={t('system_info.quick_links_desc')}
      >
        <List label={t('system_info.quick_links_title')}>
          {LINKS.map(({ key, href, icon: Icon }) => (
            <ListRow
              key={key}
              href={href}
              external
              start={<Icon size={16} />}
              title={t(`system_info.link_${key}`)}
              detail={t(`system_info.link_${key}_desc`)}
            />
          ))}
        </List>
      </Section>

      <Section
        title={t('system_info.models_title')}
        caption={t('system_info.models_desc')}
        action={
          <>
            {modelStatus && !modelsLoading && (
              <StatusLabel tone={modelStatus.tone}>{modelStatus.message}</StatusLabel>
            )}
            <Button
              size="sm"
              onClick={() => void fetchModels({ forceRefresh: true })}
              busy={modelsLoading}
            >
              {t('common.refresh')}
            </Button>
          </>
        }
        loading={modelsLoading}
      >
        {modelsLoading ? null : modelsError ? (
          <ErrorState look="line" title={t('system_info.models_error')} error={modelsError} />
        ) : models.length === 0 ? (
          <EmptyState look="line" title={t('system_info.models_empty')} />
        ) : (
          <List label={t('system_info.models_title')}>
            {groupedModels.map((group) => {
              const iconSrc = getIconForCategory(group.id);
              return (
                <ListRow
                  key={group.id}
                  start={iconSrc ? <img src={iconSrc} alt="" className={styles.icon} /> : undefined}
                  title={group.label}
                  end={t('system_info.models_count', { count: group.items.length })}
                  below={
                    <div className={styles.models}>
                      {group.items.map((model) => (
                        <Badge
                          key={`${model.name}-${model.alias ?? 'default'}`}
                          mono
                          outline
                          title={model.description || undefined}
                        >
                          {model.name}
                          {model.alias && <span className={styles.alias}> {model.alias}</span>}
                        </Badge>
                      ))}
                    </div>
                  }
                />
              );
            })}
          </List>
        )}
      </Section>

      <Dialog
        open={requestLogModalOpen}
        onClose={handleRequestLogClose}
        title={t('basic_settings.request_log_title')}
        footer={
          <>
            <Button onClick={handleRequestLogClose} disabled={requestLogSaving}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleRequestLogSave()}
              busy={requestLogSaving}
              disabled={!canEditRequestLog || !requestLogDirty}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className={styles.dialog}>
          <Callout tone="warning">{t('basic_settings.request_log_warning')}</Callout>
          <Switch
            label={t('basic_settings.request_log_enable')}
            checked={requestLogDraft}
            busy={requestLogSaving}
            lockedReason={
              canEditRequestLog ? undefined : t(`common.${auth.connectionStatus}_status`)
            }
            onChange={(value) => {
              setRequestLogDraft(value);
              setRequestLogTouched(true);
            }}
          />
        </div>
      </Dialog>
    </Page>
  );
}
