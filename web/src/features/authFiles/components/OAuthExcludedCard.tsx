import { useTranslation } from 'react-i18next';
import { Button, EmptyState, ErrorState, List, ListRow, Section } from 'pergola';
import type { OAuthConfigLoadError } from '@/features/authFiles/constants';

export type OAuthExcludedCardProps = {
  disableControls: boolean;
  excludedError: OAuthConfigLoadError;
  excluded: Record<string, string[]>;
  onRetry: () => void | Promise<void>;
  onAdd: () => void;
  onEdit: (provider: string) => void;
  onDelete: (provider: string) => void;
};

export function OAuthExcludedCard(props: OAuthExcludedCardProps) {
  const { t } = useTranslation();
  const { disableControls, excludedError, excluded, onRetry, onAdd, onEdit, onDelete } = props;

  return (
    <Section
      title={t('oauth_excluded.title')}
      headingLevel={3}
      loading={excludedError === 'loading'}
      action={
        <Button size="sm" onClick={onAdd} disabled={disableControls || excludedError !== null}>
          {t('oauth_excluded.add')}
        </Button>
      }
    >
      {excludedError === 'unsupported' ? (
        <EmptyState look="line" title={t('oauth_excluded.upgrade_required_title')}>
          {t('oauth_excluded.upgrade_required_desc')}
        </EmptyState>
      ) : excludedError === 'load' ? (
        <ErrorState
          look="line"
          title={t('notification.refresh_failed')}
          action={
            <Button size="sm" onClick={() => void onRetry()}>
              {t('common.refresh')}
            </Button>
          }
        />
      ) : excludedError === 'loading' ? null : Object.keys(excluded).length === 0 ? (
        <EmptyState look="line" title={t('oauth_excluded.list_empty_all')} />
      ) : (
        <List label={t('oauth_excluded.title')}>
          {Object.entries(excluded).map(([provider, models]) => (
            <ListRow
              key={provider}
              title={provider}
              end={
                models?.length
                  ? t('oauth_excluded.model_count', { count: models.length })
                  : t('oauth_excluded.no_models')
              }
              actions={
                <>
                  <Button size="sm" onClick={() => onEdit(provider)}>
                    {t('common.edit')}
                  </Button>
                  <Button size="sm" variant="danger-quiet" onClick={() => onDelete(provider)}>
                    {t('oauth_excluded.delete')}
                  </Button>
                </>
              }
            />
          ))}
        </List>
      )}
    </Section>
  );
}
