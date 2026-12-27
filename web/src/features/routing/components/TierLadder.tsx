import { Fragment, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusLabel, type Tone } from 'pergola';
import type { ResolvedTheme } from '@/types';
import type {
  RoutePreview,
  RouteTierState,
  RoutingDraft,
  RoutingDropTarget,
  RoutingMember,
} from '@/types/routing';
import { activeCooldownSeconds, canStepMember, tierIndexOf } from '../logic';
import { useDragAutoScroll } from '../useDragAutoScroll';
import type { DraftConflict } from '../draft';
import { DraftConflictNote } from './DraftConflictNote';
import { MemberCard } from './MemberCard';
import styles from '../RoutingPage.module.scss';

const TIER_STATE_CLASS: Partial<Record<RouteTierState, string>> = {
  active: styles.tierActive,
  skipped: styles.tierSkipped,
};

const TIER_STATE_TONE: Record<RouteTierState, Tone> = {
  active: 'ok',
  standby: 'neutral',
  skipped: 'neutral',
  cooling: 'warning',
  unknown: 'neutral',
};

export interface TierLadderProps {
  members: ReadonlyMap<string, RoutingMember>;
  draft: RoutingDraft;
  preview: RoutePreview;
  priorities: Readonly<Record<string, number>>;
  model: string | null;
  nowMs: number;
  theme: ResolvedTheme;
  entryControl: ReactNode;
  onMove: (key: string, target: RoutingDropTarget) => void;
  onStep: (key: string, direction: 'up' | 'down') => void;
  onEditWeights: (key: string) => void;
  conflicts?: readonly DraftConflict[];
  /** Tells one credential from another that takes over its file. */
  identityOf?: (key: string) => string;
  onKeep?: (key: string) => void;
}

const sameTarget = (left: RoutingDropTarget | null, right: RoutingDropTarget) =>
  left !== null &&
  left.kind === right.kind &&
  (left.kind === 'tier'
    ? left.tierId === (right as { tierId: string }).tierId
    : left.index === (right as { index: number }).index);

export function TierLadder({
  members,
  draft,
  preview,
  priorities,
  model,
  nowMs,
  theme,
  entryControl,
  onMove,
  onStep,
  onEditWeights,
  conflicts = [],
  identityOf = (key) => key,
  onKeep = () => {},
}: TierLadderProps) {
  const { t } = useTranslation();
  const [drag, setDrag] = useState<{ key: string; identity: string } | null>(null);
  // The board may be read again during a drag, and the file may hold another account then.
  const dragKey = drag && identityOf(drag.key) === drag.identity ? drag.key : null;
  const [hover, setHover] = useState<RoutingDropTarget | null>(null);
  const ladderRef = useRef<HTMLOListElement>(null);
  useDragAutoScroll(dragKey !== null, ladderRef);
  const tiers = draft.tiers;
  const routeByTier = new Map(preview.tiers.map((tier) => [tier.tierId, tier]));

  const isValidTarget = (target: RoutingDropTarget): boolean => {
    if (!dragKey) return false;
    const from = tierIndexOf(tiers, dragKey);
    if (from < 0) return false;
    if (target.kind === 'tier') return tiers[from].id !== target.tierId;
    const alone = tiers[from].memberKeys.length === 1;
    return !(alone && (target.index === from || target.index === from + 1));
  };

  const dropHandlers = (target: RoutingDropTarget) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!isValidTarget(target)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      if (!sameTarget(hover, target)) setHover(target);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      if (sameTarget(hover, target)) setHover(null);
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      if (dragKey && isValidTarget(target)) onMove(dragKey, target);
      setDrag(null);
      setHover(null);
    },
  });

  const endDrag = () => {
    setDrag(null);
    setHover(null);
  };

  const tierStateText = (state: RouteTierState | undefined): string => {
    switch (state) {
      case 'active':
        return t('routing.tier_state_active');
      case 'standby':
        return t('routing.tier_state_standby');
      case 'cooling':
        return t('routing.tier_state_cooling');
      case 'unknown':
        return t('routing.tier_state_unknown');
      default:
        return model ? t('routing.tier_state_skipped_model') : t('routing.tier_state_skipped');
    }
  };

  const renderGap = (index: number) => {
    const target: RoutingDropTarget = { kind: 'gap', index };
    const valid = isValidTarget(target);
    const hovered = sameTarget(hover, target);
    const between = index > 0;
    const className = [
      styles.gap,
      dragKey && valid ? styles.gapOpen : '',
      hovered ? styles.gapHover : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <li className={className} {...dropHandlers(target)} aria-hidden={!between || undefined}>
        <span className={styles.rail} aria-hidden="true" />
        {dragKey && valid ? (
          <span className={styles.gapDrop}>{t('routing.drop_new_tier')}</span>
        ) : between ? (
          // The rail already draws the fall-through; the sentence is for assistive tech only.
          <span className="pg-sr-only">{t('routing.connector')}</span>
        ) : null}
      </li>
    );
  };

  return (
    <ol ref={ladderRef} className={styles.ladder}>
      <li className={styles.entry}>
        <span className={styles.entryDot} aria-hidden="true" />
        <span className={styles.entryLabel}>{t('routing.entry')}</span>
        <div className={styles.entryControl}>{entryControl}</div>
      </li>
      {tiers.map((tier, index) => {
        const route = routeByTier.get(tier.id);
        const routeMembers = new Map(route?.members.map((member) => [member.key, member]));
        const target: RoutingDropTarget = { kind: 'tier', tierId: tier.id };
        const tierMembers = tier.memberKeys.flatMap((key) => members.get(key) ?? []);
        const priority = priorities[tier.memberKeys[0]] ?? 0;
        const originals = new Set(tierMembers.map((member) => member.priority));
        const original = originals.size === 1 ? [...originals][0] : null;
        const changed = tierMembers.some((member) => priorities[member.key] !== member.priority);
        const className = [
          styles.tier,
          route ? TIER_STATE_CLASS[route.state] : undefined,
          sameTarget(hover, target) ? styles.tierHover : '',
        ]
          .filter(Boolean)
          .join(' ');
        const label = index === 0 ? t('routing.tier_primary') : t('routing.tier_backup', { index });
        return (
          <Fragment key={tier.id}>
            {renderGap(index)}
            <li className={className} {...dropHandlers(target)} aria-label={label}>
              <div className={styles.tierHead}>
                <span className={styles.tierIndex} aria-hidden="true">
                  {index + 1}
                </span>
                <span className={styles.tierName}>{label}</span>
                <span className={changed ? styles.tierPriorityChanged : styles.tierPriority}>
                  {changed && original !== null
                    ? t('routing.tier_priority_changed', { from: original, to: priority })
                    : t('routing.tier_priority', { priority })}
                </span>
                <span className={styles.tierState}>
                  <StatusLabel
                    tone={TIER_STATE_TONE[route?.state ?? 'skipped']}
                    look="dot"
                    overflow="wrap"
                  >
                    {tierStateText(route?.state)}
                  </StatusLabel>
                </span>
              </div>
              <div className={styles.tierMembers}>
                {tierMembers.map((member) => (
                  <MemberCard
                    key={member.key}
                    member={member}
                    route={routeMembers.get(member.key)}
                    strategy={draft.settings.strategy}
                    weights={draft.weights[member.key] ?? []}
                    cooldownSeconds={activeCooldownSeconds(member, model, nowMs)}
                    theme={theme}
                    canMoveUp={!member.locked && canStepMember(tiers, member.key, 'up')}
                    canMoveDown={!member.locked && canStepMember(tiers, member.key, 'down')}
                    dragging={dragKey === member.key}
                    onDragStart={(key) => setDrag({ key, identity: identityOf(key) })}
                    onDragEnd={endDrag}
                    onStep={onStep}
                    onEditWeights={onEditWeights}
                  />
                ))}
              </div>
              {conflicts
                .filter(
                  ({ memberKey, reason }) =>
                    reason !== 'gone' && tier.memberKeys.includes(memberKey)
                )
                .map((conflict) => (
                  <div key={conflict.memberKey} className={styles.conflict}>
                    <DraftConflictNote conflict={conflict} onKeep={onKeep} />
                  </div>
                ))}
            </li>
          </Fragment>
        );
      })}
      {renderGap(tiers.length)}
      <li className={styles.exhausted}>
        <span className={styles.exhaustedDot} aria-hidden="true" />
        <span className={styles.entryLabel}>{t('routing.exhausted')}</span>
        <span className={styles.exhaustedText}>
          {draft.settings.requestRetry > 0
            ? t('routing.exhausted_retry', { count: draft.settings.requestRetry })
            : t('routing.exhausted_no_retry')}
        </span>
      </li>
    </ol>
  );
}
