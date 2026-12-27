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
import { readCredentials } from '@/features/authFiles/readCredentials';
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
import { routingApi } from '@/services/api/routing';
import { useAuthStore, useConfigStore, useNotificationStore, useThemeStore } from '@/stores';
import type { ResolvedTheme } from '@/types';
import type {
  RoutingBoard,
  RoutingChange,
  RoutingDropTarget,
  RoutingModelCatalog,
  RoutingPlan,
  RoutingSettings,
  RoutingTier,
} from '@/types/routing';
import { getErrorMessage } from '@/utils/helpers';
import { createSharedClock } from '@/utils/time/sharedClock';
import {
  assignPriorities,
  RoutingPriorityError,
  buildRoutingPlan,
  collectModelOptions,
  moveMember,
  neededCredentialModels,
  resolveRoute,
  stepMember,
} from './logic';
import {
  cleanDraft,
  draftTime,
  draftWithMove,
  draftWithSettings,
  draftWithWeights,
  isSameCredential,
  loadBoard,
  rebaseDraft,
  reviewOf,
  boardWith,
  savedChanges,
  savedWrites,
  withoutConflict,
  type EditedDraft,
  type LoadedBoard,
} from './draft';
import { memberDomId } from './format';
import { savePlan, type SaveResult } from './savePlan';
import { ChangeReviewDialog } from './components/ChangeReviewDialog';
import { PolicyPanel } from './components/PolicyPanel';
import { DraftConflictNote } from './components/DraftConflictNote';
import { ProviderModelRules } from './components/ProviderModelRules';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { TierLadder } from './components/TierLadder';
import { WeightDialog } from './components/WeightDialog';
import styles from './RoutingPage.module.scss';

// Cooldown chips count down coarsely; one shared timer for the whole board.
const cooldownClock = createSharedClock({ intervalMs: 5_000 });

const NO_CONFLICTS: EditedDraft['conflicts'] = [];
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
  const invalidateConfig = useConfigStore((state) => state.invalidate);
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

  const [board, setBoard] = useState<LoadedBoard | null>(null);
  const [draft, setDraft] = useState<EditedDraft | null>(null);
  const [catalog, setCatalog] = useState<RoutingModelCatalog>(EMPTY_CATALOG);
  const [modelProgress, setModelProgress] = useState<ModelProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState('');
  /** The changes that are being reviewed, as `reviewOf` names them. */
  const [review, setReview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [weightEdit, setWeightEdit] = useState<{
    key: string;
    session: number;
    board: LoadedBoard;
  } | null>(null);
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
  const current = useRef<{ board: LoadedBoard | null; draft: EditedDraft | null }>({
    board: null,
    draft: null,
  });
  useEffect(() => {
    current.current = { board, draft };
  }, [board, draft]);
  const show = useCallback((nextBoard: LoadedBoard, nextDraft: EditedDraft) => {
    current.current = { board: nextBoard, draft: nextDraft };
    setBoard(nextBoard);
    setDraft(nextDraft);
  }, []);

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

  /** Reads the board and puts the draft onto it, without the changes made up to `discardedAt`. */
  const load = useCallback(
    async (
      refetchModels = false,
      discardedAt = 0
    ): Promise<{ outcome: HeaderRefreshOutcome; read: LoadedBoard | null }> => {
      const requestId = ++requestRef.current;
      const isCurrent = () => requestId === requestRef.current;
      if (!connected) {
        setLoading(false);
        return { outcome: REFRESH_CANCELLED, read: null };
      }
      setLoading(true);
      setError(null);
      try {
        const [config, files] = await Promise.all([fetchConfig(true), readCredentials()]);
        const next = loadBoard(config.raw ?? {}, files);
        if (!isCurrent()) return { outcome: REFRESH_CANCELLED, read: next };
        const { board: before, draft: edited } = current.current;
        show(
          next,
          before && edited ? rebaseDraft(before, edited, next, discardedAt) : cleanDraft(next)
        );
        loadModels(next, requestId, refetchModels);
        return { outcome: REFRESH_OK, read: next };
      } catch (err) {
        if (!isCurrent()) return { outcome: REFRESH_CANCELLED, read: null };
        setError(getErrorMessage(err));
        return { outcome: refreshFailed(err), read: null };
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [connected, fetchConfig, loadModels, show]
  );

  useEffect(() => {
    // A new connection is a new backend, which the old one's draft says nothing about.
    void load(false, Infinity);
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
  const conflicts = draft?.conflicts ?? NO_CONFLICTS;
  /** A dropped change still waits for somebody to decide, so it isn't left without a question. */
  const undecided = dirty || conflicts.length > 0;

  const rulesRefresh = useRef<HeaderRefreshHandler | null>(null);

  // The global header refresh reloads the board and the rules; with a draft it asks first.
  const refresh = useCallback(() => {
    const reload = (discardedAt?: number) =>
      combineRefreshes([
        load(true, discardedAt).then(({ outcome }) => outcome),
        ...(rulesRefresh.current ? [rulesRefresh.current()] : []),
      ]);
    if (!undecided) return reload();
    // Agreeing drops what is there now, not what is changed while the answer is on its way.
    const askedAt = draftTime();
    return new Promise<HeaderRefreshOutcome>((resolve) => {
      showConfirmation({
        title: t('routing.unsaved_title'),
        message: t('routing.refresh_discards'),
        confirmText: t('routing.refresh'),
        cancelText: t('routing.unsaved_cancel'),
        variant: 'danger',
        onConfirm: async () => resolve(await reload(askedAt)),
        onCancel: () => resolve(REFRESH_CANCELLED),
      });
    });
  }, [undecided, load, showConfirmation, t]);

  useHeaderRefresh(refresh);

  useUnsavedChangesGuard({
    shouldBlock: undecided,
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
    (key: string, tiers: RoutingTier[]): Record<string, number> | null => {
      if (!board || !draft) return null;
      try {
        const next = assignPriorities(tiers, board.members);
        setDraft(draftWithMove(board, draft, key, tiers));
        return next;
      } catch (err) {
        if (!(err instanceof RoutingPriorityError)) throw err;
        showNotification(t('routing.locked_priority_conflict'), 'warning');
        return null;
      }
    },
    [board, draft, showNotification, t]
  );

  const currentReview = useMemo(
    () => (board && plan && plan.changes.length > 0 ? reviewOf(board, plan) : null),
    [board, plan]
  );
  useEffect(() => {
    if (review === null || saving || review === currentReview) return;
    setReview(null);
    showNotification(t('routing.review_outdated'), 'info');
  }, [currentReview, review, saving, showNotification, t]);

  // While a save runs, the review shows it to the end.
  const isReviewing = review !== null && (saving || review === currentReview);

  const handleMove = useCallback(
    (key: string, target: RoutingDropTarget) => {
      if (draft) applyTiers(key, moveMember(draft.tiers, key, target));
    },
    [draft, applyTiers]
  );

  const handleStep = useCallback(
    (key: string, direction: 'up' | 'down') => {
      if (draft) {
        const tiers = stepMember(draft.tiers, key, direction);
        const nextPriorities = applyTiers(key, tiers);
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

  const handleEditWeights = useCallback(
    (key: string) => {
      if (!board) return;
      setWeightEdit((current) => ({ key, session: (current?.session ?? 0) + 1, board }));
      setWeightOpen(true);
    },
    [board]
  );

  const handleApplyWeights = useCallback((key: string, weights: (number | null)[]) => {
    setDraft((current) => (current ? draftWithWeights(current, key, weights) : current));
  }, []);

  const handleSettings = useCallback((settings: RoutingSettings) => {
    setDraft((current) => (current ? draftWithSettings(current, settings) : current));
  }, []);

  const handleKeep = useCallback((key: string) => {
    setDraft((current) => (current ? withoutConflict(current, key) : current));
  }, []);

  const discard = () => {
    if (board) setDraft(cleanDraft(board));
  };

  const reportResult = (
    plan: RoutingPlan,
    { failed, skipped }: SaveResult,
    saved: readonly RoutingChange[]
  ) => {
    if (saved.length === plan.changes.length) {
      showNotification(t('routing.save_success', { count: saved.length }), 'success');
      return;
    }
    if (!failed) {
      showNotification(
        t('routing.save_unconfirmed', { count: plan.changes.length - saved.length }),
        'warning'
      );
      return;
    }
    const name =
      failed.key === 'settings'
        ? t('routing.config_target')
        : (members.get(failed.key)?.name ?? failed.key);
    showNotification(
      t('routing.save_partial', {
        name,
        message: getErrorMessage(failed.error, t('common.unknown_error')),
        applied: savedWrites(plan, saved),
        skipped,
      }),
      'error',
      10_000
    );
  };

  const save = async () => {
    if (!board || !plan || saving || !isReviewing) return;
    const savedAt = draftTime();
    setSaving(true);
    let result: SaveResult | null = null;
    try {
      // A write names a file, not whose it is, and the board may be hours old.
      const { outcome, read } = await load();
      const { board: shown, draft: edited } = current.current;
      if (outcome.status === 'failed') {
        showNotification(t('routing.save_unread', { message: outcome.message }), 'error');
        return;
      }
      const now = read && shown && edited ? buildRoutingPlan(shown, edited) : null;
      if (outcome.status !== 'ok' || !now || !shown || reviewOf(shown, now) !== review) {
        setReview(null);
        showNotification(t('routing.save_outdated'), 'warning');
        return;
      }
      try {
        result = await savePlan(shown, now);
      } catch (err) {
        showNotification(getErrorMessage(err, t('common.unknown_error')), 'error');
      }
      await showSaved(shown, now, result, savedAt);
    } finally {
      setSaving(false);
    }
  };

  /** Reads what became of the writes, and keeps of the draft what was not saved. */
  const showSaved = async (
    board: LoadedBoard,
    plan: RoutingPlan,
    result: SaveResult | null,
    savedAt: number
  ) => {
    setReview(null);
    // The bar stays busy until it is known what was saved. A configuration read that is already on
    // its way may be from before the writes, so it must not answer this one.
    invalidateConfig();
    const { read } = await load();
    if (!result) return;
    const saved = savedChanges(board, plan, result.confirmed, read);
    reportResult(plan, result, saved);
    const { board: shown, draft: edited } = current.current;
    if (!shown || !edited) return;
    const known = read ? shown : boardWith(shown, saved);
    const rest = rebaseDraft(shown, edited, known);
    // Saved in full, so nothing of it is left to save, whatever the board says since.
    const isDone = saved.length === plan.changes.length;
    show(known, isDone ? rebaseDraft(known, rest, known, savedAt) : rest);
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
          {conflicts
            .filter(({ reason }) => reason === 'gone')
            .map((conflict) => (
              <DraftConflictNote key={conflict.memberKey} conflict={conflict} onKeep={handleKeep} />
            ))}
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
            conflicts={conflicts}
            identityOf={(key) => JSON.stringify(board.identities[key])}
            onKeep={handleKeep}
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
  const editingMember =
    weightEdit && board && isSameCredential(weightEdit.board, board, weightEdit.key)
      ? (members.get(weightEdit.key) ?? null)
      : null;

  return (
    <Page {...frame}>
      {renderBody()}
      <p className="pg-sr-only" role="status" aria-live="polite">
        {moveAnnouncement}
      </p>

      <ProviderModelRules disableControls={!connected} refreshRef={rulesRefresh} />

      {plan ? (
        <ChangeReviewDialog
          open={isReviewing}
          changes={plan.changes}
          members={members}
          saving={saving}
          onConfirm={() => void save()}
          onClose={() => setReview(null)}
        />
      ) : null}

      {weightEdit && draft ? (
        <WeightDialog
          key={weightEdit.session}
          // The weight was typed for the credential that this file held then.
          open={weightOpen && editingMember !== null}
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
        onSave={() => board && plan && setReview(reviewOf(board, plan))}
        onDiscard={discard}
      />
    </Page>
  );
}
