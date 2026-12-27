import { useTranslation } from 'react-i18next';
import { Button, Callout } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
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
  const { mask } = useEmailMask();
  const words = {
    replaced: t(
      'routing.conflict_replaced',
      '{{name}}: this file belongs to another account now, so your change to it was dropped.',
      { name: mask(name) }
    ),
    tier: t(
      'routing.conflict_tier',
      '{{name}}: the tier you moved it to has changed, so it is back where the server has it. Move it again if you still want to.',
      { name: mask(name) }
    ),
    gone: t('routing.conflict_gone', '{{name}} is gone, so your change to it was dropped.', {
      name: mask(name),
    }),
  };
  return (
    <Callout
      tone="warning"
      look="line"
      announce="soon"
      action={
        <Button size="sm" onClick={() => onKeep(memberKey)}>
          {t('routing.conflict_keep', 'Leave it as it is')}
        </Button>
      }
    >
      {words[reason]}
    </Callout>
  );
}
