import { useRef } from 'react';
import type { TFunction } from 'i18next';
import {
  Button,
  EmptyState,
  FormField,
  IconButton,
  IconTrash,
  List,
  ListRow,
  Switch,
  TextField,
} from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import type { AliasNode, SourceNode } from './ModelMappingDiagramTypes';

interface AliasNameModalProps {
  open: boolean;
  t: TFunction;
  value: string;
  error: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

function AliasNameModal({
  open,
  t,
  value,
  error,
  onChange,
  onClose,
  onSubmit,
  title,
  label,
  placeholder,
  action,
}: AliasNameModalProps & { title: string; label: string; placeholder: string; action: string }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      initialFocus={field}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={onSubmit}>
            {action}
          </Button>
        </>
      }
    >
      <FormField label={label} error={error || undefined}>
        <TextField
          ref={field}
          mono
          value={value}
          onValueChange={onChange}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // The dialog closes at once and focus goes back to a button, which this key would press.
            event.preventDefault();
            onSubmit();
          }}
          placeholder={placeholder}
        />
      </FormField>
    </Dialog>
  );
}

export function RenameAliasModal(props: AliasNameModalProps) {
  const { t } = props;
  return (
    <AliasNameModal
      {...props}
      title={t('oauth_model_alias.diagram_rename_alias_title')}
      label={t('oauth_model_alias.diagram_rename_alias_label')}
      placeholder={t('oauth_model_alias.diagram_rename_placeholder')}
      action={t('oauth_model_alias.diagram_rename_btn')}
    />
  );
}

export function AddAliasModal(props: AliasNameModalProps) {
  const { t } = props;
  return (
    <AliasNameModal
      {...props}
      title={t('oauth_model_alias.diagram_add_alias_title')}
      label={t('oauth_model_alias.diagram_add_alias_label')}
      placeholder={t('oauth_model_alias.diagram_add_placeholder')}
      action={t('oauth_model_alias.diagram_add_btn')}
    />
  );
}

interface LinkActions {
  onToggleFork: (provider: string, sourceModel: string, alias: string, fork: boolean) => void;
  onUnlink: (provider: string, sourceModel: string, alias: string) => void;
}

interface Link {
  source: SourceNode;
  alias: string;
  fork: boolean;
}

function LinksModal({
  open,
  t,
  title,
  links,
  onClose,
  onToggleFork,
  onUnlink,
}: LinkActions & {
  open: boolean;
  t: TFunction;
  title: string;
  links: Link[];
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="lg"
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      {links.length === 0 ? (
        <EmptyState look="line" title={t('oauth_model_alias.diagram_settings_empty')} />
      ) : (
        <List framed label={title}>
          {links.map(({ source, alias, fork }) => (
            <ListRow
              key={`${source.id}-${alias}`}
              title={`${source.name} → ${alias}`}
              actions={
                <>
                  <Switch
                    size="sm"
                    labelSide="start"
                    label={t('oauth_model_alias.alias_fork_label')}
                    checked={fork}
                    onChange={(value) => onToggleFork(source.provider, source.name, alias, value)}
                  />
                  <IconButton
                    size="sm"
                    variant="danger-quiet"
                    icon={<IconTrash size={14} />}
                    label={t('oauth_model_alias.diagram_delete_link', {
                      provider: source.provider,
                      name: source.name,
                    })}
                    onClick={() => onUnlink(source.provider, source.name, alias)}
                  />
                </>
              }
            />
          ))}
        </List>
      )}
    </Dialog>
  );
}

interface SettingsAliasModalProps extends LinkActions {
  open: boolean;
  t: TFunction;
  alias: string | null;
  aliasNodes: AliasNode[];
  onClose: () => void;
}

export function SettingsAliasModal({ alias, aliasNodes, ...props }: SettingsAliasModalProps) {
  const sources = aliasNodes.find((node) => node.alias === alias)?.sources ?? [];
  return (
    <LinksModal
      {...props}
      title={props.t('oauth_model_alias.diagram_settings_title', { alias: alias ?? '' })}
      links={sources.map((source) => ({
        source,
        alias: alias ?? '',
        fork: source.aliases.find((entry) => entry.alias === alias)?.fork === true,
      }))}
    />
  );
}

interface SettingsSourceModalProps extends LinkActions {
  open: boolean;
  t: TFunction;
  source: SourceNode | null;
  onClose: () => void;
}

export function SettingsSourceModal({ source, ...props }: SettingsSourceModalProps) {
  return (
    <LinksModal
      {...props}
      title={props.t('oauth_model_alias.diagram_settings_source_title')}
      links={(source?.aliases ?? []).map((entry) => ({
        source: source as SourceNode,
        alias: entry.alias,
        fork: entry.fork === true,
      }))}
    />
  );
}
