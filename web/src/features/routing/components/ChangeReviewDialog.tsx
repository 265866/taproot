import { useTranslation } from 'react-i18next';
import { Button } from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { RoutingChange, RoutingMember } from '@/types/routing';
import { SETTING_LABEL_KEYS, formatSettingValue, formatWeightValue } from '../format';
import styles from '../RoutingPage.module.scss';

export interface ChangeReviewDialogProps {
  open: boolean;
  changes: readonly RoutingChange[];
  members: ReadonlyMap<string, RoutingMember>;
  saving: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ChangeReviewDialog({
  open,
  changes,
  members,
  saving,
  onConfirm,
  onClose,
}: ChangeReviewDialogProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();

  const describe = (change: RoutingChange): string => {
    if (change.kind === 'setting') {
      return t('routing.change_setting', {
        name: t(SETTING_LABEL_KEYS[change.field]),
        from: formatSettingValue(t, change.field, change.from),
        to: formatSettingValue(t, change.field, change.to),
      });
    }
    const member = members.get(change.memberKey);
    let name = member?.name ?? change.memberKey;
    if (change.kind === 'priority') {
      return t('routing.change_priority', { name, from: change.from, to: change.to });
    }
    if (member && member.weights.length > 1) {
      name = `${name} · ${member.weights[change.index]?.label ?? `#${change.index + 1}`}`;
    }
    return t('routing.change_weight', {
      name,
      from: formatWeightValue(t, change.from),
      to: formatWeightValue(t, change.to),
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={saving}
      title={t('routing.review_title')}
      description={t('routing.review_hint')}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={onConfirm} busy={saving}>
            {t('routing.confirm_save')}
          </Button>
        </>
      }
    >
      <ul className={styles.changeList}>
        {changes.map((change, index) => (
          <li key={index}>{mask(describe(change))}</li>
        ))}
      </ul>
    </Dialog>
  );
}
