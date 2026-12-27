import type { DragEvent, KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, IconLock, Menu, type MenuEntry } from 'pergola';
import { IconGripVertical } from '@/components/ui/icons';
import { getAuthFileIcon } from '@/features/authFiles/constants';
import type { ResolvedTheme } from '@/types';
import type { RouteMember, RoutingMember, RoutingStrategy } from '@/types/routing';
import { useEmailMask } from '@/hooks/useEmailMask';
import { formatRoutingDuration, memberDomId } from '../format';
import styles from './MemberCard.module.scss';

export interface MemberCardProps {
  member: RoutingMember;
  route: RouteMember | undefined;
  strategy: RoutingStrategy;
  weights: readonly (number | null)[];
  cooldownSeconds: number;
  theme: ResolvedTheme;
  canMoveUp: boolean;
  canMoveDown: boolean;
  dragging: boolean;
  onDragStart: (key: string) => void;
  onDragEnd: () => void;
  onStep: (key: string, direction: 'up' | 'down') => void;
  onEditWeights: (key: string) => void;
}

export function MemberCard({
  member,
  route,
  strategy,
  weights,
  cooldownSeconds,
  theme,
  canMoveUp,
  canMoveDown,
  dragging,
  onDragStart,
  onDragEnd,
  onStep,
  onEditWeights,
}: MemberCardProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const name = mask(member.name);
  const detail = mask(member.detail);
  const icon = getAuthFileIcon(member.family, theme);
  const state = route?.state;

  const handleHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp' && canMoveUp) {
      event.preventDefault();
      onStep(member.key, 'up');
    } else if (event.key === 'ArrowDown' && canMoveDown) {
      event.preventDefault();
      onStep(member.key, 'down');
    }
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (member.locked) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', memberDomId(member.key));
    onDragStart(member.key);
  };

  let chip: string | null = null;
  if (state === 'disabled') chip = t('routing.state_disabled');
  else if (state === 'cooling') {
    chip = t('routing.state_cooling', { time: formatRoutingDuration(t, cooldownSeconds) });
  } else if (state === 'blocked') chip = t('routing.state_blocked');
  else if (state === 'unknown') chip = t('routing.state_unknown');
  else if (state === 'excluded') chip = t('routing.state_excluded');

  const singleWeight = member.weights.length === 1 ? weights[0] : null;
  const showWeight =
    strategy === 'weighted-round-robin' &&
    singleWeight !== null &&
    singleWeight !== undefined &&
    state !== 'excluded';
  const muted = state === 'disabled' || state === 'ineligible';
  const share = route?.share ?? null;

  const className = [
    styles.card,
    share !== null ? styles.serving : '',
    muted ? styles.muted : '',
    dragging ? styles.dragging : '',
    member.locked ? styles.locked : '',
  ]
    .filter(Boolean)
    .join(' ');

  // The tooltip's facts are also in the menu, for a keyboard or a finger.
  const facts = [
    detail,
    state === 'ineligible' ? t('routing.state_ineligible') : '',
    member.locked ? t('routing.locked') : '',
  ].filter(Boolean);
  const tooltip = [name, ...facts].join('\n');
  const lockedReason = member.locked ? t('routing.locked_short', 'Cannot move') : undefined;

  const actions: MenuEntry[] = [
    ...facts.map((fact, index) => ({ kind: 'note' as const, id: `fact-${index}`, content: fact })),
    {
      id: 'up',
      label: t('routing.move_up'),
      disabledReason:
        lockedReason ??
        (canMoveUp ? undefined : t('routing.already_first', 'Already alone in the first tier')),
      onSelect: () => onStep(member.key, 'up'),
    },
    {
      id: 'down',
      label: t('routing.move_down'),
      disabledReason:
        lockedReason ??
        (canMoveDown ? undefined : t('routing.already_last', 'Already alone in the last tier')),
      onSelect: () => onStep(member.key, 'down'),
    },
    ...(member.weights.length > 0
      ? [
          {
            id: 'weight',
            label: t('routing.edit_weight'),
            disabledReason: lockedReason && t('routing.weight_locked', 'No file to store a weight'),
            onSelect: () => onEditWeights(member.key),
          },
        ]
      : []),
  ];

  return (
    <div
      className={className}
      draggable={!member.locked}
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      title={tooltip}
      data-member-key={memberDomId(member.key)}
      data-state={state}
    >
      {member.locked ? (
        <span
          className={styles.handle}
          role="img"
          aria-label={t('routing.locked')}
          title={t('routing.locked')}
        >
          <IconLock size={13} />
        </span>
      ) : (
        <button
          type="button"
          className={styles.handle}
          aria-label={t('routing.drag_handle', { name })}
          onKeyDown={handleHandleKeyDown}
        >
          <IconGripVertical size={14} />
        </button>
      )}

      <span className={styles.icon} aria-hidden="true">
        {icon ? <img src={icon} alt="" /> : <span>{name.charAt(0).toUpperCase()}</span>}
      </span>

      <span className={styles.body}>
        <span className={styles.name}>{name}</span>
        <span className={styles.kind}>
          {t('routing.kind_oauth')}
          {showWeight ? ` · ${t('routing.weight_badge', { weight: singleWeight })}` : null}
        </span>
      </span>

      {share !== null ? (
        <span className={styles.share}>{t('routing.share', { share })}</span>
      ) : null}
      {chip ? <Badge>{chip}</Badge> : null}

      <Menu size="sm" label={t('routing.member_actions', { name })} items={actions} />
    </div>
  );
}
