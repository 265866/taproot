import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, FormField, TextField } from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { RoutingMember, RoutingStrategy } from '@/types/routing';
import { ROUTING_WEIGHT_MAX, clampWeight } from '../logic';
import styles from '../RoutingPage.module.scss';

export interface WeightDialogProps {
  open: boolean;
  member: RoutingMember | null;
  weights: readonly (number | null)[];
  strategy: RoutingStrategy;
  onApply: (key: string, weights: (number | null)[]) => void;
  onClose: () => void;
}

const toText = (weight: number | null | undefined) =>
  weight === null || weight === undefined ? '' : String(weight);

/** The caller remounts this per opening (via `key`) so fields start from the draft. */
export function WeightDialog({
  open,
  member,
  weights,
  strategy,
  onApply,
  onClose,
}: WeightDialogProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [values, setValues] = useState<string[]>(() =>
    (member?.weights ?? []).map((_, index) => toText(weights[index]))
  );

  if (!member) return null;

  const apply = () => {
    onApply(
      member.key,
      values.map((value) => (value.trim() === '' ? null : clampWeight(Number(value))))
    );
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('routing.weight_title', { name: mask(member.name) })}
      description={t('routing.weight_hint')}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={apply}>
            {t('routing.weight_apply')}
          </Button>
        </>
      }
    >
      <div className={styles.weightList}>
        {strategy !== 'weighted-round-robin' ? (
          <Callout look="line">{t('routing.weight_inactive')}</Callout>
        ) : null}
        {member.weights.map((slot, index) => (
          <FormField key={slot.index} width="sm" label={mask(slot.label)}>
            <TextField
              type="number"
              inputMode="numeric"
              min={0}
              max={ROUTING_WEIGHT_MAX}
              step={1}
              placeholder={t('routing.weight_placeholder')}
              value={values[index] ?? ''}
              onValueChange={(typed) =>
                setValues((current) =>
                  current.map((value, position) => (position === index ? typed : value))
                )
              }
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                // The dialog closes at once and focus goes back to a button, which this key would press.
                event.preventDefault();
                apply();
              }}
            />
          </FormField>
        ))}
      </div>
    </Dialog>
  );
}
