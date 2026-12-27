import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  IconButton,
  IconRefresh,
  IconSettings,
  IconTrash,
  LinkButton,
  List,
  ListRow,
  MetaRow,
  Page,
  SearchField,
  Section,
  Select,
  SettingRow,
  Skeleton,
  StatusLabel,
  Switch,
  TextField,
} from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { IconGithub, IconSidebarStore } from '@/components/icons';
import { usePageFrame } from '@/components/layout/pageFrame';
import { TextArea } from '@/components/TextArea';
import { isOkAnswer, orLost } from '@/features/authFiles/answers';
import { useNotSent } from '@/features/authFiles/hooks/useAccountCheck';
import { BlockedGroup } from '@/features/routing/components/BlockedGroup';
import { useEmailMask } from '@/hooks/useEmailMask';
import { usePageConfirmation } from '@/hooks/usePageConfirmation';
import { REFRESH_OK, refreshFailed, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { pluginsApi, pluginStoreApi } from '@/services/api';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { getErrorMessage, isRecord } from '@/utils/helpers';
import type {
  PluginConfigField,
  PluginConfigObject,
  PluginListEntry,
  PluginListResponse,
  PluginStoreEntry,
} from '@/types';
import {
  buildPluginConfigDraft,
  buildPluginConfigPatch,
  isSecretPluginField,
  normalizePluginConfigFieldType,
  type PluginConfigDraft,
} from './pluginConfigDraft';
import {
  getPluginTitle,
  notifyPluginResourcesChanged,
  resolvePluginAssetURL,
} from './pluginResources';
import { isSamePlugin } from './pluginIdentity';
import { isPollAbort, waitForPluginState } from './pluginPolling';
import { getPluginLogo } from './pluginLogo';
import { deletePlugin, usePluginOperations } from './pluginOperations';
import { MissedResults } from './components/MissedResults';
import { PluginLogo } from './components/PluginLogo';
import { SecretFieldInput } from './components/SecretFieldInput';
import styles from './PluginsPage.module.scss';

type PluginRuntimeWaitStatus = 'ready' | 'globalDisabled' | 'timeout';

const hasStatus = (error: unknown, status: number) => isRecord(error) && error.status === status;
/** A failed read after a write does not say that the write failed. */
const asTimeout = (error: unknown): PluginRuntimeWaitStatus => {
  if (isPollAbort(error)) throw error;
  return 'timeout';
};

export function PluginsPage() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const frame = usePageFrame();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const clearConfigCache = useConfigStore((state) => state.clearCache);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = usePageConfirmation();
  const { notifyChanged } = useNotSent();

  const [data, setData] = useState<PluginListResponse | null>(null);
  const [storeLogos, setStoreLogos] = useState<{
    apiBase: string;
    entries: PluginStoreEntry[];
  } | null>(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingPlugin, setEditingPlugin] = useState<PluginListEntry | null>(null);
  const [draft, setDraft] = useState<PluginConfigDraft | null>(null);
  /** The settings that the draft was made from. */
  const [opened, setOpened] = useState<PluginConfigObject>({});
  /** What somebody else has saved since, in fields that a save would replace. */
  const [theirs, setTheirs] = useState<PluginConfigObject>({});
  const [mutatingID, setMutatingID] = useState('');
  const [openingConfigID, setOpeningConfigID] = useState('');
  // The switch position a toggle asked for, shown until the backend reports the new state.
  const [pendingToggle, setPendingToggle] = useState<{ id: string; enabled: boolean } | null>(null);
  const configRequestSeq = useRef(0);
  const pollAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    pollAbort.current = controller;
    return () => controller.abort();
  }, []);

  const connected = connectionStatus === 'connected';

  const loadPlugins = useCallback(async () => {
    if (!connected) {
      setLoading(false);
      const message = t('notification.connection_required');
      setError(message);
      return refreshFailed(message);
    }

    setLoading(true);
    setError('');
    try {
      const plugins = await pluginsApi.list();
      setData(plugins);
      return REFRESH_OK;
    } catch (err: unknown) {
      const message = hasStatus(err, 404)
        ? t('plugin_management.unsupported_backend')
        : getErrorMessage(err, t('plugin_management.load_failed'));
      setError(message);
      return refreshFailed(message);
    } finally {
      setLoading(false);
    }
  }, [connected, t]);

  const waitForPluginRuntimeState = useCallback(
    async (id: string, enabled: boolean, timeoutMs?: number): Promise<PluginRuntimeWaitStatus> => {
      const result = await waitForPluginState(
        id,
        (item, response) =>
          enabled
            ? !response.pluginsEnabled || (item.registered && item.effectiveEnabled)
            : !item.effectiveEnabled,
        timeoutMs,
        undefined,
        pollAbort.current?.signal
      );
      setData(result.response);
      if (enabled && !result.response.pluginsEnabled) {
        return 'globalDisabled';
      }
      return result.timedOut ? 'timeout' : 'ready';
    },
    []
  );

  useHeaderRefresh(loadPlugins, connected);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  useEffect(() => {
    setStoreLogos(null);
    if (!connected || !data) return;
    let cancelled = false;
    void pluginStoreApi.list().then(
      (response) => {
        if (!cancelled) {
          setStoreLogos({ apiBase, entries: response.plugins });
        }
      },
      () => {
        // Store metadata is optional; its failure must not block plugin management.
      }
    );
    return () => {
      cancelled = true;
    };
  }, [connected, apiBase, data]);

  const logoEntries = connected && storeLogos?.apiBase === apiBase ? storeLogos.entries : [];

  const { page, running, missed } = usePluginOperations(
    useCallback(({ plugins }) => (plugins ? setData(plugins) : void loadPlugins()), [loadPlugins])
  );
  const isOperating = running.length > 0;

  const pluginStats = useMemo(() => {
    const plugins = data?.plugins ?? [];
    return {
      discovered: plugins.length,
      registered: plugins.filter((plugin) => plugin.registered).length,
      configured: plugins.filter((plugin) => plugin.configured).length,
      effective: plugins.filter((plugin) => plugin.effectiveEnabled).length,
    };
  }, [data?.plugins]);

  const visiblePlugins = useMemo(() => {
    const query = filter.trim().toLowerCase();
    const plugins = data?.plugins ?? [];
    if (!query) return plugins;

    return plugins.filter((plugin) => {
      const haystack = [
        plugin.id,
        plugin.path,
        plugin.metadata?.name,
        plugin.metadata?.author,
        plugin.metadata?.version,
        plugin.metadata?.githubRepository,
        ...plugin.menus.map((menu) => `${menu.menu} ${menu.path} ${menu.description}`),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [data?.plugins, filter]);

  const resolvePluginAsset = useCallback(
    (value: string) => resolvePluginAssetURL(value, apiBase),
    [apiBase]
  );

  const openConfigSheet = async (plugin: PluginListEntry) => {
    if (openingConfigID || mutatingID || isOperating) return;

    const requestSeq = configRequestSeq.current + 1;
    configRequestSeq.current = requestSeq;
    setOpeningConfigID(plugin.id);
    setEditingPlugin(plugin);
    setDraft(null);

    try {
      const currentConfig = await pluginsApi.getConfig(plugin.id);
      if (configRequestSeq.current !== requestSeq) return;

      setOpened(currentConfig);
      setTheirs({});
      setDraft(buildPluginConfigDraft(plugin, currentConfig));
    } catch (err: unknown) {
      if (configRequestSeq.current !== requestSeq) return;

      setEditingPlugin(null);
      setDraft(null);
      showNotification(
        hasStatus(err, 404)
          ? t('plugin_management.config_not_found')
          : `${t('plugin_management.config_load_failed')}: ${getErrorMessage(
              err,
              t('plugin_management.config_load_failed')
            )}`,
        'error'
      );
    } finally {
      if (configRequestSeq.current === requestSeq) {
        setOpeningConfigID('');
      }
    }
  };

  const closeConfigSheet = () => {
    if (mutatingID || openingConfigID || isOperating) return;
    setEditingPlugin(null);
    setDraft(null);
  };

  const updateDraft = (updater: (current: PluginConfigDraft) => PluginConfigDraft) => {
    setDraft((current) => (current ? updater(current) : current));
  };

  /** Whether the server still has this plugin under its ID, which is all that a write names. */
  const isAsShown = async (plugin: PluginListEntry): Promise<boolean> => {
    const signal = pollAbort.current?.signal;
    const plugins = await pluginsApi.list();
    const name = getPluginTitle(plugin);
    if (signal?.aborted) {
      showNotification(t('plugin_store.withdrawn', { name }), 'info');
      return false;
    }
    const now = plugins.plugins.find(({ id }) => id === plugin.id);
    if (now && isSamePlugin(plugin, now)) return true;
    setData(plugins);
    notifyChanged(name);
    return false;
  };

  const handleTogglePlugin = async (plugin: PluginListEntry, enabled: boolean) => {
    if (isOperating) return;
    setMutatingID(plugin.id);
    setPendingToggle({ id: plugin.id, enabled });
    try {
      if (!(await isAsShown(plugin))) return;
      const isTaken = isOkAnswer(await orLost(pluginsApi.updateEnabled(plugin.id, enabled)));
      clearConfigCache();
      // Without a clear answer there is nothing to wait for, and one read says how it is.
      const status = await waitForPluginRuntimeState(
        plugin.id,
        enabled,
        isTaken ? undefined : 0
      ).catch(asTimeout);
      if (status === 'ready') {
        notifyPluginResourcesChanged();
        showNotification(t('plugin_management.toggle_success'), 'success');
      } else if (!isTaken && status === 'timeout') {
        showNotification(
          t('plugin_store.unconfirmed', { name: getPluginTitle(plugin) }),
          'warning'
        );
      } else {
        showNotification(
          t(
            status === 'globalDisabled'
              ? 'plugin_management.global_disabled_hint'
              : 'plugin_management.runtime_pending'
          ),
          'warning'
        );
      }
    } catch (err: unknown) {
      if (isPollAbort(err)) return;
      showNotification(
        `${t('plugin_management.toggle_failed')}: ${getErrorMessage(
          err,
          t('plugin_management.toggle_failed')
        )}`,
        'error'
      );
    } finally {
      setMutatingID('');
      setPendingToggle(null);
    }
  };

  const theirsText = Object.entries(theirs)
    .map(([name, value]) => {
      const field = editingPlugin?.configFields.find((item) => item.name === name);
      const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
      const shown = value == null || text === '' ? '—' : text;
      return `${name}: ${field && isSecretPluginField(field) ? '•••' : shown}`;
    })
    .join('; ');

  const handleDeletePlugin = (plugin: PluginListEntry) => {
    if (!connected || mutatingID || openingConfigID || isOperating) return;
    askDelete(plugin);
  };

  const askDelete = (plugin: PluginListEntry, changed = false) => {
    const name = getPluginTitle(plugin);
    const question = t('plugin_management.delete_confirm_message', { name, id: plugin.id });
    showConfirmation({
      title: t('plugin_management.delete_confirm_title'),
      // One text, because an address inside an element would not be masked.
      message: changed ? `${t('plugin_management.changed_ask_again')} ${question}` : question,
      variant: 'danger',
      confirmText: t('plugin_management.delete_plugin'),
      onConfirm: async () => {
        const outcome = await deletePlugin(page, plugin);
        if (outcome.status === 'refused') return;
        if (outcome.status === 'changed') {
          if (outcome.now) {
            askDelete(outcome.now, true);
            return;
          }
          showNotification(t('plugin_management.not_deleted_changed', { name }), 'warning');
          return;
        }
        if (editingPlugin?.id === plugin.id) {
          setEditingPlugin(null);
          setDraft(null);
        }
      },
    });
  };

  const handleSaveConfig = async () => {
    if (!editingPlugin || !draft || openingConfigID || mutatingID || isOperating) return;
    const { patch, errors } = buildPluginConfigPatch(draft, editingPlugin.configFields, t);

    if (Object.keys(errors).length > 0) {
      setDraft({ ...draft, errors });
      showNotification(t('plugin_management.validation_failed'), 'warning');
      return;
    }

    if (Object.keys(patch).length === 0) {
      setEditingPlugin(null);
      setDraft(null);
      showNotification(t('plugin_management.save_success'), 'success');
      return;
    }

    setMutatingID(editingPlugin.id);
    try {
      if (!(await isAsShown(editingPlugin))) return;
      const holds = (config: PluginConfigObject, wanted: PluginConfigObject, field: string) =>
        JSON.stringify(config[field] ?? null) === JSON.stringify(wanted[field] ?? null);
      const fields = Object.keys(patch);
      const now = await pluginsApi.getConfig(editingPlugin.id);
      const changed = fields.filter(
        (field) => !holds(now, opened, field) && !holds(now, patch, field)
      );
      if (changed.length > 0) {
        const values = Object.fromEntries(changed.map((field) => [field, now[field]]));
        setOpened((current) => ({ ...current, ...values }));
        setTheirs((current) => ({ ...current, ...values }));
        showNotification(t('taproot_settings.changed_meanwhile'), 'warning');
        return;
      }
      const answer: unknown = await orLost(pluginsApi.patchConfig(editingPlugin.id, patch));
      if (!isOkAnswer(answer)) {
        const saved = await pluginsApi.getConfig(editingPlugin.id).catch(() => null);
        if (!saved || !fields.every((field) => holds(saved, patch, field))) {
          showNotification(t('common.unconfirmed'), 'warning');
          return;
        }
      }
      clearConfigCache();
      const enabledChanged =
        typeof patch.enabled === 'boolean' && patch.enabled !== editingPlugin.enabled;
      const status = enabledChanged
        ? await waitForPluginRuntimeState(editingPlugin.id, patch.enabled === true).catch(asTimeout)
        : await loadPlugins().then((): PluginRuntimeWaitStatus => 'ready');
      if (status === 'ready') {
        notifyPluginResourcesChanged();
      }
      setEditingPlugin(null);
      setDraft(null);
      if (status === 'ready') {
        showNotification(t('plugin_management.save_success'), 'success');
      } else {
        showNotification(
          t(
            status === 'globalDisabled'
              ? 'plugin_management.global_disabled_hint'
              : 'plugin_management.runtime_pending'
          ),
          'warning'
        );
      }
    } catch (err: unknown) {
      if (isPollAbort(err)) return;
      showNotification(
        `${t('plugin_management.save_failed')}: ${getErrorMessage(
          err,
          t('plugin_management.save_failed')
        )}`,
        'error'
      );
    } finally {
      setMutatingID('');
    }
  };

  const handleFieldChange = (fieldName: string, value: string | boolean) => {
    updateDraft((current) => ({
      ...current,
      values: { ...current.values, [fieldName]: value },
      errors: { ...current.errors, [fieldName]: '' },
      touchedFields: { ...current.touchedFields, [fieldName]: true },
    }));
  };

  const handlePriorityChange = (value: string) => {
    updateDraft((current) => ({
      ...current,
      priority: value,
      errors: { ...current.errors, priority: '' },
      priorityTouched: true,
    }));
  };

  const savingConfig = Boolean(editingPlugin && mutatingID === editingPlugin.id);

  const renderFieldEditor = (field: PluginConfigField) => {
    if (!draft) return null;
    const fieldType = normalizePluginConfigFieldType(field);
    const value = draft.values[field.name];
    const textValue = typeof value === 'string' ? value : '';
    const change = (next: string | boolean) => handleFieldChange(field.name, next);

    let control: ReactNode;
    if (fieldType === 'boolean') {
      control = <Switch hideLabel label={field.name} checked={value === true} onChange={change} />;
    } else if (fieldType === 'enum' && field.enumValues.length > 0) {
      control = (
        <Select
          width="full"
          value={textValue || null}
          options={field.enumValues.map((item) => ({ value: item, label: item }))}
          onChange={change}
          placeholder={t('plugin_management.select_placeholder')}
          missingLabel={(missing) => missing}
          disabled={savingConfig}
        />
      );
    } else if (fieldType === 'array' || fieldType === 'object') {
      control = (
        <TextArea
          mono
          value={textValue}
          onValueChange={change}
          placeholder={fieldType === 'array' ? '[]' : '{}'}
          disabled={savingConfig}
        />
      );
    } else if (isSecretPluginField(field)) {
      control = (
        <SecretFieldInput
          name={field.name}
          value={textValue}
          onValueChange={change}
          disabled={savingConfig}
        />
      );
    } else {
      control = (
        <TextField
          value={textValue}
          onValueChange={change}
          inputMode={fieldType === 'integer' || fieldType === 'number' ? 'decimal' : undefined}
          disabled={savingConfig}
        />
      );
    }

    return (
      <SettingRow
        key={field.name}
        label={field.name}
        description={field.description || undefined}
        error={draft.errors[field.name] || undefined}
        controlWidth={fieldType === 'array' || fieldType === 'object' ? 'lg' : 'md'}
      >
        {control}
      </SettingRow>
    );
  };

  const actionBusy = Boolean(mutatingID || openingConfigID || isOperating);
  const canRefresh = connected && !loading && !mutatingID && !isOperating;

  const renderPlugin = (plugin: PluginListEntry) => {
    const logo = resolvePluginAsset(getPluginLogo(plugin, logoEntries));
    const github = plugin.metadata?.githubRepository.trim();
    const toggling = pendingToggle?.id === plugin.id ? pendingToggle : null;

    return (
      <ListRow
        key={plugin.id}
        start={<PluginLogo key={logo} src={logo} />}
        title={getPluginTitle(plugin)}
        tags={
          <>
            {plugin.effectiveEnabled ? (
              <StatusLabel tone="ok" look="pill">
                {t('plugin_management.status_effective')}
              </StatusLabel>
            ) : (
              <Badge>{t('plugin_management.status_inactive')}</Badge>
            )}
            {plugin.registered ? (
              <Badge>{t('plugin_management.registered')}</Badge>
            ) : (
              <StatusLabel tone="warning">{t('plugin_management.not_registered')}</StatusLabel>
            )}
            <Badge>
              {plugin.configured
                ? t('plugin_management.configured')
                : t('plugin_management.not_configured')}
            </Badge>
            {plugin.supportsOAuth ? <Badge>{t('plugin_management.oauth')}</Badge> : null}
          </>
        }
        detail={
          <MetaRow>
            <span className={styles.code}>{plugin.id}</span>
            {plugin.metadata?.version || null}
            {plugin.metadata?.author || null}
            {plugin.path ? <span className={styles.code}>{plugin.path}</span> : null}
          </MetaRow>
        }
        actions={
          <div className={styles.actions}>
            {toggling ? (
              <span className={styles.applying} role="status">
                {t('plugin_management.applying')}
              </span>
            ) : null}
            <BlockedGroup blocked={!connected || (actionBusy && !toggling)}>
              <Switch
                hideLabel
                label={t('plugin_management.enabled')}
                checked={toggling ? toggling.enabled : plugin.enabled}
                busy={toggling !== null}
                onChange={(enabled) => void handleTogglePlugin(plugin, enabled)}
              />
            </BlockedGroup>
            <Button
              size="sm"
              icon={<IconSettings size={14} />}
              onClick={() => void openConfigSheet(plugin)}
              disabled={!connected || actionBusy}
              busy={openingConfigID === plugin.id}
            >
              {t('plugin_management.edit_config')}
            </Button>
            <Button
              size="sm"
              variant="danger-quiet"
              icon={<IconTrash size={14} />}
              onClick={() => handleDeletePlugin(plugin)}
              disabled={!connected || actionBusy}
              busy={running.some(
                ({ kind, pluginId }) => kind === 'delete' && pluginId === plugin.id
              )}
            >
              {t('plugin_management.delete_plugin')}
            </Button>
            {github ? (
              <IconButton
                size="sm"
                variant="secondary"
                href={github}
                external
                icon={<IconGithub size={14} />}
                label={t('plugin_management.open_repository')}
              />
            ) : null}
          </div>
        }
      />
    );
  };

  return (
    <Page
      {...frame}
      heading={t('plugin_management.title')}
      meta={t('plugin_management.description')}
      notice={
        error || missed.length > 0 || (data && !data.pluginsEnabled) ? (
          <div className={styles.notices}>
            <MissedResults results={missed} />
            {error ? <Callout tone="danger">{mask(error)}</Callout> : null}
            {data && !data.pluginsEnabled ? (
              <Callout tone="warning">{t('plugin_management.global_disabled_hint')}</Callout>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {data ? (
        <MetaRow>
          <StatusLabel tone={data.pluginsEnabled ? 'ok' : 'neutral'} look="dot">
            {t('plugin_management.global_status')}{' '}
            {data.pluginsEnabled
              ? t('plugin_management.global_enabled')
              : t('plugin_management.global_disabled')}
          </StatusLabel>
          <span>
            {t('plugin_management.plugins_dir')}{' '}
            <span className={styles.code}>{data.pluginsDir || 'plugins'}</span>
          </span>
          <span>
            {t('plugin_management.discovered')} {pluginStats.discovered}
          </span>
          <span>
            {t('plugin_management.effective')} {pluginStats.effective}/{pluginStats.registered}
          </span>
        </MetaRow>
      ) : null}

      <div className={styles.toolbar}>
        <div className={styles.search}>
          <SearchField
            value={filter}
            onChange={setFilter}
            label={t('plugin_management.search_label')}
            placeholder={t('plugin_management.search_placeholder')}
          />
        </div>
        <Button
          icon={<IconRefresh size={14} />}
          onClick={() => void loadPlugins()}
          disabled={!canRefresh}
          busy={loading}
        >
          {t('plugin_management.refresh')}
        </Button>
        <LinkButton icon={<IconSidebarStore size={14} />} href="/plugin-store">
          {t('plugin_store.title')}
        </LinkButton>
      </div>

      {loading ? (
        <div className={styles.skeletons} aria-busy="true">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} height={52} />
          ))}
        </div>
      ) : visiblePlugins.length === 0 && (data?.plugins.length ?? 0) > 0 ? (
        <EmptyState
          kind="no-match"
          title={t('plugin_management.no_matches')}
          action={
            <Button size="sm" onClick={() => setFilter('')}>
              {t('plugin_management.clear_search')}
            </Button>
          }
        >
          {t('plugin_management.no_matches_desc', { query: filter.trim() })}
        </EmptyState>
      ) : visiblePlugins.length === 0 ? (
        <EmptyState
          title={t('plugin_management.no_plugins')}
          action={
            <Button
              size="sm"
              icon={<IconRefresh size={14} />}
              onClick={() => void loadPlugins()}
              disabled={!connected}
            >
              {t('plugin_management.refresh')}
            </Button>
          }
        >
          {t('plugin_management.no_plugins_desc')}
        </EmptyState>
      ) : (
        <List framed label={t('plugin_management.title')}>
          {visiblePlugins.map(renderPlugin)}
        </List>
      )}

      <Dialog
        open={Boolean(editingPlugin && draft)}
        onClose={closeConfigSheet}
        closeOnOutside
        size="lg"
        title={
          editingPlugin
            ? t('plugin_management.config_title', { name: getPluginTitle(editingPlugin) })
            : t('plugin_management.edit_config')
        }
        description={editingPlugin?.id}
        busy={savingConfig}
        footer={
          <>
            <Button onClick={closeConfigSheet} disabled={savingConfig}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => void handleSaveConfig()} busy={savingConfig}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        {draft && editingPlugin ? (
          <BlockedGroup blocked={savingConfig}>
            <div className={styles.form}>
              {Object.keys(theirs).length > 0 && (
                <Callout tone="warning" announce="soon">
                  {t('taproot_settings.changed_by_others', { values: theirsText })}
                </Callout>
              )}
              <Section headingLevel={3} title={t('plugin_management.base_settings')}>
                <SettingRow
                  label={t('plugin_management.enabled')}
                  description={t('plugin_management.enabled_hint')}
                >
                  <Switch
                    hideLabel
                    label={t('plugin_management.enabled')}
                    checked={draft.enabled}
                    onChange={(enabled) =>
                      updateDraft((current) => ({ ...current, enabled, enabledTouched: true }))
                    }
                  />
                </SettingRow>
                <SettingRow
                  label={t('plugin_management.priority')}
                  error={draft.errors.priority || undefined}
                  controlWidth="md"
                >
                  <TextField
                    value={draft.priority}
                    onValueChange={handlePriorityChange}
                    inputMode="numeric"
                    disabled={savingConfig}
                  />
                </SettingRow>
              </Section>
              <Section headingLevel={3} title={t('plugin_management.config_fields')}>
                {editingPlugin.configFields.length > 0 ? (
                  editingPlugin.configFields.map((field) => renderFieldEditor(field))
                ) : (
                  <EmptyState look="line" title={t('plugin_management.no_config_fields')} />
                )}
              </Section>
            </div>
          </BlockedGroup>
        ) : null}
      </Dialog>
    </Page>
  );
}
