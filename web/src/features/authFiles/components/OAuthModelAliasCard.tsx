import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  IconChevronUp,
  List,
  ListRow,
  Section,
  SegmentedControl,
} from 'pergola';
import { ModelMappingDiagram, type ModelMappingDiagramRef } from '@/components/modelAlias';
import { BlockedGroup } from '@/features/routing/components/BlockedGroup';
import type { OAuthModelAliasEntry } from '@/types';
import type { AuthFileModelItem, OAuthConfigLoadError } from '@/features/authFiles/constants';
import styles from './OAuthModelAliasCard.module.scss';

type ViewMode = 'diagram' | 'list';

export type OAuthModelAliasCardProps = {
  disableControls: boolean;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onRetry: () => void | Promise<void>;
  onAdd: () => void;
  onEditProvider: (provider?: string) => void;
  onDeleteProvider: (provider: string) => void;
  modelAliasError: OAuthConfigLoadError;
  modelAlias: Record<string, OAuthModelAliasEntry[]>;
  allProviderModels: Record<string, AuthFileModelItem[]>;
  onUpdate: (provider: string, sourceModel: string, newAlias: string) => Promise<void>;
  onDeleteLink: (provider: string, sourceModel: string, alias: string) => void;
  onToggleFork: (
    provider: string,
    sourceModel: string,
    alias: string,
    fork: boolean
  ) => Promise<void>;
  onRenameAlias: (oldAlias: string, newAlias: string) => Promise<void>;
  onDeleteAlias: (aliasName: string) => void;
};

export function OAuthModelAliasCard(props: OAuthModelAliasCardProps) {
  const { t } = useTranslation();
  const diagramRef = useRef<ModelMappingDiagramRef | null>(null);
  const {
    disableControls,
    viewMode,
    onViewModeChange,
    onRetry,
    onAdd,
    onEditProvider,
    onDeleteProvider,
    modelAliasError,
    modelAlias,
    allProviderModels,
    onUpdate,
    onDeleteLink,
    onToggleFork,
    onRenameAlias,
    onDeleteAlias,
  } = props;

  const blocked = disableControls || modelAliasError !== null;

  return (
    <Section
      title={t('oauth_model_alias.title')}
      headingLevel={3}
      loading={modelAliasError === 'loading'}
      action={
        <div className={styles.actions}>
          <BlockedGroup blocked={blocked}>
            <SegmentedControl
              size="sm"
              label={t('oauth_model_alias.title')}
              value={viewMode}
              onChange={onViewModeChange}
              options={[
                { value: 'list', label: t('oauth_model_alias.view_mode_list') },
                { value: 'diagram', label: t('oauth_model_alias.view_mode_diagram') },
              ]}
            />
          </BlockedGroup>
          <Button size="sm" onClick={onAdd} disabled={blocked}>
            {t('oauth_model_alias.add')}
          </Button>
        </div>
      }
    >
      {modelAliasError === 'unsupported' ? (
        <EmptyState look="line" title={t('oauth_model_alias.upgrade_required_title')}>
          {t('oauth_model_alias.upgrade_required_desc')}
        </EmptyState>
      ) : modelAliasError === 'load' ? (
        <ErrorState
          look="line"
          title={t('notification.refresh_failed')}
          action={
            <Button size="sm" onClick={() => void onRetry()}>
              {t('common.refresh')}
            </Button>
          }
        />
      ) : modelAliasError === 'loading' ? null : Object.keys(modelAlias).length === 0 ? (
        <EmptyState look="line" title={t('oauth_model_alias.list_empty_all')} />
      ) : viewMode === 'diagram' ? (
        <div className={styles.chart}>
          <div className={styles.chartHead}>
            <h4 className={styles.chartTitle}>{t('oauth_model_alias.chart_title')}</h4>
            <IconButton
              size="sm"
              icon={<IconChevronUp size={14} />}
              label={t('oauth_model_alias.diagram_collapse')}
              onClick={() => diagramRef.current?.collapseAll()}
              disabled={blocked}
            />
          </div>
          <ModelMappingDiagram
            ref={diagramRef}
            modelAlias={modelAlias}
            allProviderModels={allProviderModels}
            onUpdate={onUpdate}
            onDeleteLink={onDeleteLink}
            onToggleFork={onToggleFork}
            onRenameAlias={onRenameAlias}
            onDeleteAlias={onDeleteAlias}
            onEditProvider={onEditProvider}
            onDeleteProvider={onDeleteProvider}
          />
        </div>
      ) : (
        <List label={t('oauth_model_alias.title')}>
          {Object.entries(modelAlias).map(([provider, mappings]) => (
            <ListRow
              key={provider}
              title={provider}
              end={
                mappings?.length
                  ? t('oauth_model_alias.model_count', { count: mappings.length })
                  : t('oauth_model_alias.no_models')
              }
              actions={
                <>
                  <Button size="sm" onClick={() => onEditProvider(provider)}>
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-quiet"
                    onClick={() => onDeleteProvider(provider)}
                  >
                    {t('oauth_model_alias.delete')}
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
