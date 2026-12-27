import { useTranslation } from 'react-i18next';
import { Button, Callout } from 'pergola';
import type { DraftConflict } from '../draft';

/** Says that a change could not be carried over to the board as it is now, until somebody decides. */
export function DraftConflictNote({
  conflict: { memberKey, name, reason },
  onKeep,
}: {
  conflict: DraftConflict;
  onKeep: (key: string) => void;
}) {
  const { t } = useTranslation();
  const words = {
    replaced: t('routing.conflict_replaced', { name }),
    tier: t('routing.conflict_tier', { name }),
    gone: t('routing.conflict_gone', { name }),
  };
  return (
    <Callout
      tone="warning"
      look="line"
      announce="soon"
      action={
        <Button size="sm" onClick={() => onKeep(memberKey)}>
          {t('routing.conflict_keep')}
        </Button>
      }
    >
      {words[reason]}
    </Callout>
  );
}
