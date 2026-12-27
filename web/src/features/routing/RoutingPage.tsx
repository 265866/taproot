/**
 * Routing board: CPA's priority tiers as one arrangement.
 *
 * Every move, weight and setting is a local draft until it is saved as one plan. Saving writes
 * credentials one by one, then the configuration once, and always reloads the board afterwards
 * so it shows what actually landed. Whatever did not land stays in the draft.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Combobox, EmptyState, ErrorState, Page, SaveBar, Skeleton } from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import {
  combineRefreshes,
  REFRESH_CANCELLED,
  REFRESH_OK,
  refreshFailed,
  useHeaderRefresh,
  type HeaderRefreshHandler,
  type HeaderRefreshOutcome,
} from '@/hooks/useHeaderRefresh';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { buildRoutingBoard, routingApi, type RoutingApplyResult } from '@/services/api/routing';
import { useAuthStore, useConfigStore, useNotificationStore, useThemeStore } from '@/stores';
import type { ResolvedTheme } from '@/types';
import type {
  RoutingBoard,
  RoutingDraft,
  RoutingDropTarget,
  RoutingModelCatalog,
  RoutingSettings,
  RoutingTier,
} from '@/types/routing';
import { getErrorMessage } from '@/utils/helpers';
import { createSharedClock } from '@/utils/time/sharedClock';
import {
  assignPriorities,
  boardAfterWrites,
  RoutingPriorityError,
  buildRoutingPlan,
  collectModelOptions,
  draftFromBoard,
  moveMember,
  neededCredentialModels,
  rebaseDraft,
  resolveRoute,
  stepMember,
} from './logic';
import { memberDomId } from './format';
import { ChangeReviewDialog } from './components/ChangeReviewDialog';
import { PolicyPanel } from './components/PolicyPanel';
import { ProviderModelRules } from './components/ProviderModelRules';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { TierLadder } from './components/TierLadder';
import { WeightDialog } from './components/WeightDialog';
import styles from './RoutingPage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

// Cooldown chips count down coarsely; one shared timer for the whole board.
const cooldownClock = createSharedClock({ intervalMs: 5_000 });

const EMPTY_CATALOG: RoutingModelCatalog = { credentials: {} };

interface ModelProgress {
  done: number;
  total: number;
}

export function RoutingPage() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const resolvedTheme: ResolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const nowMs = useSyncExternalStore(
    cooldownClock.subscribe,
    cooldownClock.getSnapshot,
    cooldownClock.getSnapshot
  );
  const frame = usePageFrame();
  const pageTransitionLayer = usePageTransitionLayer();
  // A page sliding out must not hold room at the bottom for its save bar.
  const isCurrentLayer = pageTransitionLayer ? pageTransitionLayer.isCurrentLayer : true;

  const [board, setBoard] = useState<RoutingBoard | null>(null);
  const [draft, setDraft] = useState<RoutingDraft | null>(null);
  const [catalog, setCatalog] = useState<RoutingModelCatalog>(EMPTY_CATALOG);
  const [modelProgress, setModelProgress] = useState<ModelProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [weightEdit, setWeightEdit] = useState<{ key: string; session: number } | null>(null);
  const [weightOpen, setWeightOpen] = useState(false);
  // What moved, not the sentence about it: the name is masked whenever it is drawn.
  const [lastMove, setLastMove] = useState<{
    name: string;
    tierIndex: number;
    priority: number;
  } | null>(null);
  const requestRef = useRef(0);
  const catalogRef = useRef<RoutingModelCatalog>(EMPTY_CATALOG);
  // What a board that arrives now has to be merged with: the page stays editable while it loads.
  const current = useRef<{ board: RoutingBoard | null; draft: RoutingDraft | null }>({
    board: null,
    draft: null,
  });
  useEffect(() => {
    current.current = { board, draft };
  }, [board, draft]);

  const connected = connectionStatus === 'connected';

  const loadModels = useCallback((next: RoutingBoard, requestId: number, refetch: boolean) => {
    const isCurrent = () => requestId === requestRef.current;
    const credentials = neededCredentialModels(next, catalogRef.current, refetch);
    const total = credentials.length;
    if (total === 0) {
      setModelProgress(null);
      return;
    }
    let done = 0;
    setModelProgress({ done, total });
    void routingApi.loadCredentialModels(credentials, (id, models) => {
      if (!isCurrent()) return;
      done += 1;
      catalogRef.current = {
        credentials: { ...catalogRef.current.credentials, [id]: models },
      };
      setCatalog(catalogRef.current);
      setModelProgress(done >= total ? null : { done, total });
    });
  }, []);

  /** Reads the board. The draft's changes are carried over unless they are to be discarded. */
  const load = useCallback(
    async (refetchModels = false, discardDraft = false): Promise<HeaderRefreshOutcome> => {
      const requestId = ++requestRef.current;
      const isCurrent = () => requestId === requestRef.current;
      if (!connected) {
        setLoading(false);
        return REFRESH_CANCELLED;
      }
      setLoading(true);
      setError(null);
      try {
        const [config, files] = await Promise.all([
          fetchConfig(true),
          routingApi.listCredentials(),
        ]);
        if (!isCurrent()) return REFRESH_CANCELLED;
        const next = buildRoutingBoard(config.raw ?? {}, files);
        const { board: before, draft: edited } = current.current;
        const keepsDraft = before && edited && !discardDraft;
        setBoard(next);
        setDraft(keepsDraft ? rebaseDraft(before, edited, next) : draftFromBoard(next));
        loadModels(next, requestId, refetchModels);
        return REFRESH_OK;
      } catch (err) {
        if (!isCurrent()) return REFRESH_CANCELLED;
        setError(getErrorMessage(err));
        return refreshFailed(err);
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [connected, fetchConfig, loadModels]
  );

  useEffect(() => {
    // A new connection is a new backend, which the old one's draft says nothing about.
    void load(false, true);
    return () => {
      // Late responses from this mount must not land on a later one.
      requestRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    // A new connection is a new backend: model lists are not shared across it.
    catalogRef.current = EMPTY_CATALOG;
    setCatalog(EMPTY_CATALOG);
  }, [connectionStatus]);

  const plan = useMemo(
    () => (board && draft ? buildRoutingPlan(board, draft) : null),
    [board, draft]
  );
  const dirty = Boolean(plan && plan.changes.length > 0);

  const rulesRefresh = useRef<HeaderRefreshHandler | null>(null);

  // The global header refresh reloads the board and the rules; with a draft it asks first.
  const refresh = useCallback(() => {
    const reload = (discardDraft: boolean) =>
      combineRefreshes([
        load(true, discardDraft),
        ...(rulesRefresh.current ? [rulesRefresh.current()] : []),
      ]);
    if (!dirty) return reload(false);
    return new Promise<HeaderRefreshOutcome>((resolve) => {
      showConfirmation({
        title: t('routing.unsaved_title'),
        message: t('routing.refresh_discards'),
        confirmText: t('routing.refresh'),
        cancelText: t('routing.unsaved_cancel'),
        variant: 'danger',
        onConfirm: async () => resolve(await reload(true)),
        onCancel: () => resolve(REFRESH_CANCELLED),
      });
    });
  }, [dirty, load, showConfirmation, t]);

  useHeaderRefresh(refresh);

  useUnsavedChangesGuard({
    shouldBlock: dirty,
    dialog: {
      title: t('routing.unsaved_title'),
      message: t('routing.unsaved_message'),
      confirmText: t('routing.unsaved_confirm'),
      cancelText: t('routing.unsaved_cancel'),
      variant: 'danger',
    },
  });

  const members = useMemo(
    () => new Map((board?.members ?? []).map((member) => [member.key, member])),
    [board]
  );
  const priorities = useMemo(
    () => (board && draft ? assignPriorities(draft.tiers, board.members) : {}),
    [board, draft]
  );
  const selectedModel = model.trim() || null;
  const preview = useMemo(
    () => (board && draft ? resolveRoute(board, draft, catalog, selectedModel, nowMs) : null),
    [board, draft, catalog, selectedModel, nowMs]
  );
  const modelOptions = useMemo(
    () => (board ? collectModelOptions(board, catalog) : []),
    [board, catalog]
  );

  /** The priorities of the applied arrangement, or null when locked members forbid it. */
  const applyTiers = useCallback(
    (tiers: RoutingTier[]): Record<string, number> | null => {
      if (!board || !draft) return null;
      try {
        const next = assignPriorities(tiers, board.members);
        setDraft({ ...draft, tiers });
        return next;
      } catch (err) {
        if (!(err instanceof RoutingPriorityError)) throw err;
        showNotification(t('routing.locked_priority_conflict'), 'warning');
        return null;
      }
    },
    [board, draft, showNotification, t]
  );

  const handleMove = useCallback(
    (key: string, target: RoutingDropTarget) => {
      if (draft) applyTiers(moveMember(draft.tiers, key, target));
    },
    [draft, applyTiers]
  );

  const handleStep = useCallback(
    (key: string, direction: 'up' | 'down') => {
      if (draft) {
        const tiers = stepMember(draft.tiers, key, direction);
        const nextPriorities = applyTiers(tiers);
        const index = tiers.findIndex((tier) => tier.memberKeys.includes(key));
        if (nextPriorities && index >= 0) {
          setLastMove({
            name: members.get(key)?.name ?? '',
            tierIndex: index,
            priority: nextPriorities[key],
          });
        }
      }
      // Keep keyboard focus on the moved card after it re-renders in its new tier.
      requestAnimationFrame(() => {
        const card = document.querySelector<HTMLElement>(
          `[data-member-key="${memberDomId(key)}"] button`
        );
        card?.focus();
      });
    },
    [draft, applyTiers, members]
  );

  const handleEditWeights = useCallback((key: string) => {
    setWeightEdit((current) => ({ key, session: (current?.session ?? 0) + 1 }));
    setWeightOpen(true);
  }, []);

  const handleApplyWeights = useCallback((key: string, weights: (number | null)[]) => {
    setDraft((current) =>
      current ? { ...current, weights: { ...current.weights, [key]: weights } } : current
    );
  }, []);

  const handleSettings = useCallback((settings: RoutingSettings) => {
    setDraft((current) => (current ? { ...current, settings } : current));
  }, []);

  const discard = () => {
    if (board) setDraft(draftFromBoard(board));
  };

  const reportResult = (result: RoutingApplyResult) => {
    if (!result.failed) {
      showNotification(t('routing.save_success', { count: plan?.changes.length ?? 0 }), 'success');
      return;
    }
    const failedKey = result.failed.key;
    const name =
      failedKey === 'config'
        ? t('routing.config_target')
        : (members.get(failedKey)?.name ?? failedKey);
    showNotification(
      t('routing.save_partial', {
        name,
        message: getErrorMessage(result.failed.error, t('common.unknown_error')),
        applied: result.applied.length,
        skipped: result.notAttempted.length,
      }),
      'error',
      10_000
    );
  };

  const save = async () => {
    if (!board || !plan || saving) return;
    setSaving(true);
    try {
      const result = await routingApi.applyPlan(board, plan);
      setBoard(boardAfterWrites(board, plan, result.applied));
      reportResult(result);
    } catch (err) {
      showNotification(getErrorMessage(err, t('common.unknown_error')), 'error');
    } finally {
      setSaving(false);
      setReviewOpen(false);
      await load();
    }
  };

  const entryControl = (
    <div className={styles.modelPicker}>
      <Combobox
        mode="free"
        label={t('routing.model_placeholder')}
        placeholder={t('routing.model_placeholder')}
        value={model}
        onChange={setModel}
        options={modelOptions.map((option) => ({ value: option, label: option }))}
      />
      {modelProgress ? (
        <span className={styles.modelProgress} role="status">
          {t('routing.models_loading', { done: modelProgress.done, total: modelProgress.total })}
        </span>
      ) : null}
    </div>
  );

  const renderBody = () => {
    if (loading && !board) {
      return (
        <div className={styles.skeletons} aria-busy="true" aria-label={t('routing.loading')}>
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} height={88} />
          ))}
        </div>
      );
    }
    if (error !== null && !board) {
      return (
        <ErrorState
          title={mask(t('routing.load_failed', { message: error || t('common.unknown_error') }))}
          action={<Button onClick={() => void load()}>{t('routing.retry')}</Button>}
        />
      );
    }
    if (!board || !draft || !preview) return null;
    if (board.members.length === 0) {
      return <EmptyState title={t('routing.empty_title')}>{t('routing.empty_desc')}</EmptyState>;
    }
    return (
      <div className={styles.layout}>
        <section className={styles.board} aria-label={t('routing.title')}>
          <TierLadder
            members={members}
            draft={draft}
            preview={preview}
            priorities={priorities}
            model={selectedModel}
            nowMs={nowMs}
            theme={resolvedTheme}
            entryControl={entryControl}
            onMove={handleMove}
            onStep={handleStep}
            onEditWeights={handleEditWeights}
          />
          <p className={styles.footnote}>{t('routing.footnote')}</p>
        </section>
        <PolicyPanel settings={draft.settings} disabled={saving} onChange={handleSettings} />
      </div>
    );
  };

  const moveAnnouncement = lastMove
    ? t('routing.moved_announcement', {
        name: mask(lastMove.name),
        tier:
          lastMove.tierIndex === 0
            ? t('routing.tier_primary')
            : t('routing.tier_backup', { index: lastMove.tierIndex }),
        priority: lastMove.priority,
      })
    : '';
  const editingMember = weightEdit ? (members.get(weightEdit.key) ?? null) : null;

  return (
    <Page {...frame}>
      {renderBody()}
      <p className="pg-sr-only" role="status" aria-live="polite">
        {moveAnnouncement}
      </p>

      <ProviderModelRules disableControls={!connected} refreshRef={rulesRefresh} />

      {plan ? (
        <ChangeReviewDialog
          open={reviewOpen}
          changes={plan.changes}
          members={members}
          saving={saving}
          onConfirm={() => void save()}
          onClose={() => setReviewOpen(false)}
        />
      ) : null}

      {weightEdit && draft ? (
        <WeightDialog
          key={weightEdit.session}
          open={weightOpen}
          member={editingMember}
          weights={draft.weights[weightEdit.key] ?? []}
          strategy={draft.settings.strategy}
          onApply={handleApplyWeights}
          onClose={() => setWeightOpen(false)}
        />
      ) : null}

      <SaveBar
        open={isCurrentLayer && dirty}
        status={t('routing.dirty_count', { count: plan?.changes.length ?? 0 })}
        saveLabel={t('routing.save')}
        busy={saving}
        disabledReason={connected ? undefined : t('notification.connection_required')}
        onSave={() => setReviewOpen(true)}
        onDiscard={discard}
      />
    </Page>
  );
}
