import { useTranslation } from 'react-i18next';
import { Button, Callout } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { QueryState } from '../hooks/useTaprootQuery';
import { formatDateTime } from '../logic/format';

/** A failed load with its reason and Retry. */
export function LoadError({
  message,
  note,
  onRetry,
}: {
  message: string;
  note?: string | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  return (
    <Callout
      tone="danger"
      action={
        <Button size="sm" onClick={onRetry}>
          {t('taproot_usage.retry')}
        </Button>
      }
    >
      <p>{mask(t('taproot_usage.load_failed', { message }))}</p>
      {note ? (
        <p>
          <strong>{note}</strong>
        </p>
      ) : null}
    </Callout>
  );
}

/**
 * A failed load, with Retry. When older data stays on screen, the banner says when it loaded and
 * whether it answers the current selection, so it is not read as the new range's numbers.
 */
export function QueryError({ query }: { query: QueryState<unknown> }) {
  const { t } = useTranslation();
  if (!query.error) return null;
  const shown =
    query.data !== null && query.updatedAt !== null
      ? t(query.current ? 'taproot_usage.stale_current' : 'taproot_usage.stale_previous', {
          time: formatDateTime(query.updatedAt),
        })
      : null;
  return <LoadError message={query.error.message} note={shown} onRetry={query.reload} />;
}
