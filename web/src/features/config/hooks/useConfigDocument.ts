// 两阶段保存：预览前读取 → 确认时再读取；服务端变化则重新预览。
// 可视化仅提交 v8 字段差异，源码保留整份 YAML 保存。
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parse as parseYaml, parseDocument } from 'yaml';
import { isRefusal } from '@/features/authFiles/answers';
import { useConfigStore, useNotificationStore } from '@/stores';
import {
  configFileApi,
  isConfigChangedError,
  type ConfigYamlSnapshot,
} from '@/services/api/configFile';
import { apiClient } from '@/services/api/client';
import {
  REFRESH_CANCELLED,
  REFRESH_OK,
  refreshFailed,
  type HeaderRefreshOutcome,
} from '@/hooks/useHeaderRefresh';
import {
  applyConfigPatch,
  buildConfigPatch,
  ConfigDraftConflictError,
  hasConfigPatchChanges,
  rebaseConfigDraft,
  type ConfigPatchPlan,
} from '@/services/api/configPatch';
import { VisualConfigWriteError } from '@/hooks/useVisualConfig';
import type { ConfigEditorMode } from '../constants';
import { mergeLines } from '../lineDiff';
import { readConfigBoolean } from '../visualConfigBoolean';

function readServerSection(yamlContent: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = parseYaml(yamlContent);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const server: unknown = (parsed as Record<string, unknown>).server;
    if (!server || typeof server !== 'object' || Array.isArray(server)) return null;
    return server as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function readCommercialModeFromYaml(yamlContent: string): boolean {
  return readConfigBoolean(readServerSection(yamlContent)?.['commercial-mode'], false);
}

/** The server binds its listener and loads its TLS key pair only when it starts. */
export function hasListenerSettingsChange(beforeYaml: string, afterYaml: string): boolean {
  const read = (yaml: string) => {
    const server = readServerSection(yaml);
    return JSON.stringify([server?.host ?? null, server?.port ?? null, server?.tls ?? null]);
  };
  return read(beforeYaml) !== read(afterYaml);
}

/** Why the open review differs from what the user last saw: the server changed under it. */
export type ConfigReviewNotice = 'server_changed' | 'rebased' | 'conflict';

/**
 * A source draft edited from `baseYaml`, prepared against the newer `latestYaml`: the user's
 * line edits replayed onto it when they do not touch the lines the server changed, otherwise
 * the draft as typed, which would replace those server changes.
 */
export function rebaseSourceDraft(
  baseYaml: string,
  draftYaml: string,
  latestYaml: string
): { draft: string; notice: ConfigReviewNotice | null } {
  if (latestYaml === baseYaml) return { draft: draftYaml, notice: null };
  // The server has it already, from a save whose answer got lost. It may have laid it out anew.
  if (normalizeYamlForVisualDiff(latestYaml) === normalizeYamlForVisualDiff(draftYaml)) {
    return { draft: latestYaml, notice: null };
  }
  // The server ends the file with a line break, which is nobody's change.
  const typed =
    latestYaml.endsWith('\n') && !draftYaml.endsWith('\n') ? `${draftYaml}\n` : draftYaml;
  const merged = mergeLines(baseYaml, typed, latestYaml);
  return merged === null
    ? { draft: draftYaml, notice: 'conflict' }
    : { draft: merged, notice: 'rebased' };
}

export function hasTrustedProxiesChange(beforeYaml: string, afterYaml: string): boolean {
  const read = (yaml: string): string[] => {
    try {
      const parsed: unknown = parseYaml(yaml);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
      const server: unknown = (parsed as Record<string, unknown>).server;
      if (!server || typeof server !== 'object' || Array.isArray(server)) return [];
      const value: unknown = (server as Record<string, unknown>)['trusted-proxies'];
      return Array.isArray(value)
        ? [...new Set(value.filter((entry): entry is string => typeof entry === 'string'))].sort()
        : [];
    } catch {
      return [];
    }
  };
  return JSON.stringify(read(beforeYaml)) !== JSON.stringify(read(afterYaml));
}

function normalizeYamlForVisualDiff(yamlContent: string): string {
  try {
    const doc = parseDocument(yamlContent);
    return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
  } catch {
    return yamlContent;
  }
}

export type UseConfigDocumentArgs = {
  /** 当前编辑模式（旧实现中的 activeTab）。 */
  mode: ConfigEditorMode;
  visualDirty: boolean;
  visualParseError: string | null;
  loadVisualValuesFromYaml: (yaml: string) => { ok: true } | { ok: false; error: string };
  rebaseVisualValuesFromYaml: (
    serverYaml: string,
    draftYaml: string
  ) => { ok: true } | { ok: false; error: string };
  applyVisualChangesToYaml: (yaml: string) => string;
};

export function buildConfigSaveDraft(
  latestServerYaml: string,
  sourceDraftYaml: string,
  sourceDirty: boolean,
  mode: ConfigEditorMode,
  applyVisualChanges: (yaml: string) => string
): string {
  if (sourceDirty) {
    if (mode === 'source') return sourceDraftYaml;
    throw new Error('Unsaved source edits must be saved or discarded before visual editing');
  }
  return applyVisualChanges(latestServerYaml);
}

/**
 * 未编辑源码的模式往返不应重载可视化值，否则会清空字段级 dirty，改变并发合并策略。
 * YAML 曾解析失败时仍须重试解析，避免仅靠切换模式绕过错误。
 */
export function shouldReloadVisualDraft(sourceDirty: boolean, visualParseError: string | null) {
  return sourceDirty || visualParseError !== null;
}

export function useConfigDocument({
  mode,
  visualDirty,
  visualParseError,
  loadVisualValuesFromYaml,
  rebaseVisualValuesFromYaml,
  applyVisualChangesToYaml,
}: UseConfigDocumentArgs) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);

  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [error, setError] = useState('');
  // 仅表示用户在源码编辑器中改过草稿；可视化字段同步到 content 不得修改它。
  const [sourceDirty, setSourceDirty] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [serverYaml, setServerYaml] = useState('');
  const [mergedYaml, setMergedYaml] = useState('');
  const [previewServerYaml, setPreviewServerYaml] = useState('');
  const [previewMode, setPreviewMode] = useState<ConfigEditorMode>('visual');
  const [previewPlan, setPreviewPlan] = useState<ConfigPatchPlan | null>(null);
  const [reviewNotice, setReviewNotice] = useState<ConfigReviewNotice | null>(null);
  const previewRevision = useRef<number | null>(null);
  // The server text `content` was derived from: the base of a source draft's three-way rebase.
  const sourceBase = useRef('');
  const operationId = useRef(0);

  // Ignore old reads/completions after unmount, another load, or an ABA connection switch.
  const beginOperation = useCallback(() => {
    const id = ++operationId.current;
    const revision = apiClient.getConnectionRevision();
    return {
      revision,
      isCurrent: () => id === operationId.current && revision === apiClient.getConnectionRevision(),
    };
  }, []);

  const isDirty = sourceDirty || visualDirty;

  const describeSaveError = useCallback(
    (err: unknown) =>
      err instanceof ConfigDraftConflictError
        ? t('config_management.concurrent_list_conflict', { path: err.path.join('.') })
        : err instanceof VisualConfigWriteError
          ? t('config_management.visual_write_failed', { message: err.message })
          : err instanceof Error
            ? err.message
            : '',
    [t]
  );

  const showServerContent = useCallback((yaml: string) => {
    setContent(yaml);
    sourceBase.current = yaml;
  }, []);

  const loadConfig = useCallback(async (): Promise<HeaderRefreshOutcome> => {
    const operation = beginOperation();
    setLoading(true);
    setError('');
    try {
      const data = await configFileApi.fetchConfigYaml();
      if (!operation.isCurrent()) return REFRESH_CANCELLED;
      showServerContent(data);
      setRecoveryRequired(false);
      setSourceDirty(false);
      setDiffModalOpen(false);
      setServerYaml(data);
      setMergedYaml(data);
      setPreviewServerYaml(data);
      loadVisualValuesFromYaml(data);
      return REFRESH_OK;
    } catch (err: unknown) {
      if (!operation.isCurrent()) return REFRESH_CANCELLED;
      const message = err instanceof Error ? err.message : t('notification.refresh_failed');
      setError(message);
      return refreshFailed(message);
    } finally {
      if (operation.isCurrent()) setLoading(false);
    }
  }, [beginOperation, loadVisualValuesFromYaml, showServerContent, t]);

  useEffect(() => {
    void loadConfig();
    return () => {
      operationId.current += 1;
    };
  }, [loadConfig]);

  // After a partial mutation the current server, not the original load, must become the
  // dirty baseline. Retain the intended edits while also adopting untouched concurrent values.
  const recoverVisualDraft = useCallback(
    (latestYaml: string) => {
      // The server may already contain the list mutations. Replaying old visual IDs
      // against that new order would apply deletions/reorders twice and lose conditions.
      const draftYaml = rebaseConfigDraft(previewServerYaml, mergedYaml, latestYaml);
      const result = rebaseVisualValuesFromYaml(latestYaml, draftYaml);
      if (!result.ok) throw new Error(result.error);
      showServerContent(latestYaml);
      setPreviewServerYaml(latestYaml);
      setServerYaml(latestYaml);
      setMergedYaml(draftYaml);
      setRecoveryRequired(false);
      return draftYaml;
    },
    [mergedYaml, previewServerYaml, rebaseVisualValuesFromYaml, showServerContent]
  );

  /** The server changed while the review was open: show the review again against it. */
  const reviewAgainst = useCallback(
    (latest: ConfigYamlSnapshot) => {
      let nextMergedYaml: string;
      let notice: ConfigReviewNotice | null = 'server_changed';
      if (sourceDirty) {
        const rebased = rebaseSourceDraft(sourceBase.current, content, latest.yaml);
        nextMergedYaml = rebased.draft;
        notice = rebased.notice;
        if (rebased.notice === 'rebased') {
          setContent(rebased.draft);
          sourceBase.current = latest.yaml;
        }
      } else {
        nextMergedYaml = applyVisualChangesToYaml(latest.yaml);
      }
      const nextPlan =
        previewMode === 'visual' ? buildConfigPatch(latest.yaml, nextMergedYaml) : null;
      const nextServerYaml = !sourceDirty ? normalizeYamlForVisualDiff(latest.yaml) : latest.yaml;

      setPreviewPlan(nextPlan);
      setPreviewServerYaml(latest.yaml);
      setServerYaml(nextServerYaml);
      setMergedYaml(nextMergedYaml);
      setReviewNotice(notice);

      if (nextPlan ? !hasConfigPatchChanges(nextPlan) : nextServerYaml === nextMergedYaml) {
        setSourceDirty(false);
        setDiffModalOpen(false);
        setReviewNotice(null);
        showServerContent(latest.yaml);
        loadVisualValuesFromYaml(latest.yaml);
        showNotification(t('config_management.diff.no_changes'), 'info');
      }
    },
    [
      applyVisualChangesToYaml,
      content,
      loadVisualValuesFromYaml,
      previewMode,
      showNotification,
      showServerContent,
      sourceDirty,
      t,
    ]
  );

  const handleConfirmSave = useCallback(async () => {
    if (!diffModalOpen || saving) return;
    const operation = beginOperation();
    if (previewRevision.current !== operation.revision) return;
    let writeAttempted = false;
    let written = false;
    setSaving(true);
    try {
      const latest = await configFileApi.fetchConfigSnapshot();
      if (!operation.isCurrent()) return;
      if (latest.yaml !== previewServerYaml) {
        reviewAgainst(latest);
        return;
      }
      const latestServerYaml = latest.yaml;

      const previousCommercialMode = readCommercialModeFromYaml(latestServerYaml);
      const nextCommercialMode = readCommercialModeFromYaml(mergedYaml);
      const commercialModeChanged = previousCommercialMode !== nextCommercialMode;
      const trustedProxiesChanged = hasTrustedProxiesChange(latestServerYaml, mergedYaml);
      const listenerChanged = hasListenerSettingsChange(latestServerYaml, mergedYaml);

      if (previewMode === 'visual' && !previewPlan) return;
      writeAttempted = true;
      try {
        if (previewMode === 'visual' && previewPlan) {
          await applyConfigPatch(previewPlan, operation.revision, latest.etag);
        } else {
          await configFileApi.saveConfigYaml(mergedYaml, latest.etag);
        }
      } catch (writeError: unknown) {
        // The conditional first write wrote nothing: another writer saved after this read.
        if (!isConfigChangedError(writeError)) throw writeError;
        writeAttempted = false;
        const changed = await configFileApi.fetchConfigSnapshot();
        if (!operation.isCurrent()) return;
        reviewAgainst(changed);
        return;
      }
      written = true;
      if (!operation.isCurrent()) return;
      useConfigStore.getState().clearCache();
      const latestContent = await configFileApi.fetchConfigYaml();
      if (!operation.isCurrent()) return;
      setSourceDirty(false);
      setRecoveryRequired(false);
      setDiffModalOpen(false);
      setReviewNotice(null);
      showServerContent(latestContent);
      setServerYaml(latestContent);
      setMergedYaml(latestContent);
      setPreviewServerYaml(latestContent);
      loadVisualValuesFromYaml(latestContent);

      // Keep the global config store in sync so sidebar / other pages reflect YAML changes immediately.
      try {
        useConfigStore.getState().clearCache();
        await useConfigStore.getState().fetchConfig(true);
      } catch (refreshError: unknown) {
        if (!operation.isCurrent()) return;
        const message =
          refreshError instanceof Error
            ? refreshError.message
            : typeof refreshError === 'string'
              ? refreshError
              : '';
        showNotification(
          `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
          'error'
        );
      }

      if (!operation.isCurrent()) return;
      showNotification(t('config_management.save_success'), 'success');
      if (commercialModeChanged) {
        showNotification(t('notification.commercial_mode_restart_required'), 'warning');
      }
      if (trustedProxiesChanged) {
        showNotification(t('notification.trusted_proxies_restart_required'), 'warning');
      }
      if (listenerChanged) {
        showNotification(t('notification.listener_restart_required'), 'warning');
      }
    } catch (err: unknown) {
      if (!operation.isCurrent()) return;
      const message = describeSaveError(err);
      if (writeAttempted && previewMode === 'visual') {
        // v8 field mutations are not a transaction. Never roll back with a full document.
        // Re-read immediately so changing an already-applied value back remains a dirty edit.
        setDiffModalOpen(false);
        setReviewNotice(null);
        setRecoveryRequired(true);
        useConfigStore.getState().clearCache();
        showNotification(`${t('config_management.precise_save_incomplete')}: ${message}`, 'error');
        try {
          const latestYaml = await configFileApi.fetchConfigYaml();
          if (!operation.isCurrent()) return;
          recoverVisualDraft(latestYaml);
          if (
            readCommercialModeFromYaml(previewServerYaml) !== readCommercialModeFromYaml(latestYaml)
          ) {
            showNotification(t('notification.commercial_mode_restart_required'), 'warning');
          }
          if (hasTrustedProxiesChange(previewServerYaml, latestYaml)) {
            showNotification(t('notification.trusted_proxies_restart_required'), 'warning');
          }
          if (hasListenerSettingsChange(previewServerYaml, latestYaml)) {
            showNotification(t('notification.listener_restart_required'), 'warning');
          }
        } catch (recoveryError) {
          if (!operation.isCurrent()) return;
          // Until readback succeeds, freeze editing against the stale baseline. Saving retries
          // recovery; reloading can explicitly replace the draft from the server.
          showNotification(
            recoveryError instanceof ConfigDraftConflictError
              ? t('config_management.concurrent_list_conflict', {
                  path: recoveryError.path.join('.'),
                })
              : t('config_management.precise_save_recovery_required'),
            'error'
          );
        }
        if (!operation.isCurrent()) return;
        try {
          await useConfigStore.getState().fetchConfig(true);
        } catch {
          // Keep the primary mutation/readback error; the cache is already invalidated.
        }
      } else if (written || (writeAttempted && !isRefusal(err))) {
        // It may be saved, but nothing has shown it. The text stays, and the next save compares it.
        showNotification(t('common.unconfirmed'), 'warning');
      } else {
        showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
      }
    } finally {
      if (operation.isCurrent()) setSaving(false);
    }
  }, [
    beginOperation,
    describeSaveError,
    diffModalOpen,
    saving,
    loadVisualValuesFromYaml,
    mergedYaml,
    previewMode,
    previewPlan,
    recoverVisualDraft,
    reviewAgainst,
    previewServerYaml,
    showNotification,
    showServerContent,
    t,
  ]);

  const handleSave = useCallback(async () => {
    if (saving || diffModalOpen) return;
    if (mode === 'visual' && sourceDirty) {
      showNotification(t('config_management.source_changes_before_visual'), 'warning');
      return;
    }
    if (mode === 'visual' && visualParseError) {
      showNotification(t('config_management.visual_mode_save_blocked'), 'error');
      return;
    }

    const operation = beginOperation();
    setSaving(true);
    try {
      const latest = await configFileApi.fetchConfigSnapshot();
      const latestServerYaml = latest.yaml;
      if (!operation.isCurrent()) return;
      if (mode === 'visual' || !sourceDirty) {
        const latestDocument = parseDocument(latestServerYaml);
        if (latestDocument.errors.length > 0) {
          showNotification(
            t('config_management.visual_mode_latest_yaml_invalid', {
              message:
                latestDocument.errors[0]?.message ??
                t('config_management.visual_mode_save_blocked'),
            }),
            'error'
          );
          return;
        }
      }

      // Generated source still merges visual edits onto fresh YAML; a real source draft is
      // replayed onto it when the server changed since the draft's base.
      let notice: ConfigReviewNotice | null = null;
      let nextMergedYaml: string;
      if (recoveryRequired) {
        nextMergedYaml = recoverVisualDraft(latestServerYaml);
      } else if (sourceDirty && mode === 'source') {
        const rebased = rebaseSourceDraft(sourceBase.current, content, latestServerYaml);
        nextMergedYaml = rebased.draft;
        notice = rebased.notice;
        if (rebased.notice === 'rebased') {
          setContent(rebased.draft);
          sourceBase.current = latestServerYaml;
        }
      } else {
        nextMergedYaml = buildConfigSaveDraft(
          latestServerYaml,
          content,
          sourceDirty,
          mode,
          applyVisualChangesToYaml
        );
      }

      // In visual-origin saves, applyVisualChangesToYaml re-serializes YAML via parseDocument → toString,
      // which may reformat comments/whitespace. Normalize the server YAML through the same pipeline
      // so the diff only shows actual value changes, not cosmetic reformatting.
      let diffOriginal = latestServerYaml;
      if (!sourceDirty) {
        diffOriginal = normalizeYamlForVisualDiff(latestServerYaml);
      }

      const nextPlan =
        mode === 'visual' ? buildConfigPatch(latestServerYaml, nextMergedYaml) : null;
      if (nextPlan ? !hasConfigPatchChanges(nextPlan) : diffOriginal === nextMergedYaml) {
        setSourceDirty(false);
        showServerContent(latestServerYaml);
        setServerYaml(latestServerYaml);
        setMergedYaml(nextMergedYaml);
        setPreviewServerYaml(latestServerYaml);
        loadVisualValuesFromYaml(latestServerYaml);
        showNotification(t('config_management.diff.no_changes'), 'info');
        return;
      }

      setServerYaml(diffOriginal);
      setMergedYaml(nextMergedYaml);
      setPreviewServerYaml(latestServerYaml);
      setPreviewMode(mode);
      setPreviewPlan(nextPlan);
      setReviewNotice(notice);
      previewRevision.current = operation.revision;
      setDiffModalOpen(true);
    } catch (err: unknown) {
      if (!operation.isCurrent()) return;
      const message = describeSaveError(err);
      showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
    } finally {
      if (operation.isCurrent()) setSaving(false);
    }
  }, [
    applyVisualChangesToYaml,
    beginOperation,
    describeSaveError,
    diffModalOpen,
    saving,
    content,
    sourceDirty,
    recoveryRequired,
    recoverVisualDraft,
    loadVisualValuesFromYaml,
    mode,
    showNotification,
    showServerContent,
    t,
    visualParseError,
  ]);

  /** 可视化→源码时只物化当前字段值，不把同步动作冒充为用户源码编辑。 */
  const syncContentFromVisual = useCallback((value: string) => {
    setContent(value);
  }, []);

  /** 源码编辑器 onChange：写入内容并记录真正的源码草稿。 */
  const handleChange = useCallback((value: string) => {
    setContent(value);
    setSourceDirty(true);
  }, []);

  /** Reloads from the server, asking first when that would drop a draft. */
  const refresh = useCallback((): Promise<HeaderRefreshOutcome> => {
    if (saving || diffModalOpen) return Promise.resolve(REFRESH_CANCELLED);
    if (!isDirty) return loadConfig();
    return new Promise((resolve) => {
      showConfirmation({
        title: t('common.unsaved_changes_title'),
        message: t('config_management.reload_confirm_message'),
        confirmText: t('config_management.reload'),
        cancelText: t('common.cancel'),
        variant: 'danger',
        onConfirm: async () => resolve(await loadConfig()),
        onCancel: () => resolve(REFRESH_CANCELLED),
      });
    });
  }, [diffModalOpen, isDirty, loadConfig, saving, showConfirmation, t]);

  const handleReload = useCallback(() => {
    void refresh();
  }, [refresh]);

  /** 无需联网，直接恢复最近一次成功读取的原始服务端 YAML。 */
  const handleDiscard = useCallback(() => {
    if (!isDirty) return;
    if (recoveryRequired) {
      handleReload();
      return;
    }

    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('config_management.discard_confirm_message'),
      confirmText: t('config_management.actions.discard'),
      cancelText: t('common.cancel'),
      variant: 'danger',
      onConfirm: () => {
        showServerContent(previewServerYaml);
        setSourceDirty(false);
        setDiffModalOpen(false);
        setReviewNotice(null);
        setServerYaml(previewServerYaml);
        setMergedYaml(previewServerYaml);
        loadVisualValuesFromYaml(previewServerYaml);
      },
    });
  }, [
    handleReload,
    isDirty,
    loadVisualValuesFromYaml,
    previewServerYaml,
    recoveryRequired,
    showConfirmation,
    showServerContent,
    t,
  ]);

  const closeDiff = useCallback(() => {
    setDiffModalOpen(false);
    setReviewNotice(null);
  }, []);

  return {
    content,
    syncContentFromVisual,
    loading,
    saving,
    recoveryRequired,
    error,
    sourceDirty,
    isDirty,
    diffModalOpen,
    reviewNotice,
    serverYaml,
    mergedYaml,
    loadConfig,
    refresh,
    handleSave,
    handleConfirmSave,
    handleChange,
    handleReload,
    handleDiscard,
    closeDiff,
  };
}
