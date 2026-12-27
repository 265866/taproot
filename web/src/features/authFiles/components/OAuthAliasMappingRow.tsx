import { useTranslation } from 'react-i18next';
import { Combobox, FormField, IconButton, IconTrash, Switch, TextField } from 'pergola';
import { BlockedGroup } from '@/features/routing/components/BlockedGroup';
import type { OAuthModelAliasEntry } from '@/types';
import styles from './OAuthEditor.module.scss';

interface OAuthAliasMappingRowProps {
  entry: OAuthModelAliasEntry;
  index: number;
  options: { value: string; label?: string }[];
  disabled: boolean;
  canRemove: boolean;
  /** Set after a save attempt when the row has only one of its two fields. */
  missingField?: 'name' | 'alias';
  onChange: (field: keyof OAuthModelAliasEntry, value: string | boolean) => void;
  onRemove: () => void;
}

export function OAuthAliasMappingRow({
  entry,
  index,
  options,
  disabled,
  canRemove,
  missingField,
  onChange,
  onRemove,
}: OAuthAliasMappingRowProps) {
  const { t } = useTranslation();

  return (
    <div
      className={styles.mapping}
      role="group"
      aria-label={t('oauth_model_alias.mapping_row', { number: index + 1 })}
    >
      <span className={styles.mappingNumber} aria-hidden="true">
        {index + 1}
      </span>
      <div className={styles.mappingFields}>
        <FormField
          label={t('oauth_model_alias.alias_name_placeholder')}
          error={missingField === 'name' ? t('oauth_model_alias.missing_source') : undefined}
        >
          <Combobox
            mode="free"
            mono
            placeholder={t('oauth_model_alias.alias_name_placeholder')}
            value={entry.name}
            onChange={(value) => onChange('name', value)}
            disabled={disabled}
            options={options.map((option) => ({
              value: option.value,
              label: option.value,
              detail: option.label,
              search: option.label,
            }))}
          />
        </FormField>
        <span className={styles.mappingArrow} aria-hidden="true">
          →
        </span>
        <FormField
          label={t('oauth_model_alias.alias_placeholder')}
          error={missingField === 'alias' ? t('oauth_model_alias.missing_alias') : undefined}
        >
          <TextField
            mono
            placeholder={t('oauth_model_alias.alias_placeholder')}
            value={entry.alias}
            onValueChange={(value) => onChange('alias', value)}
            disabled={disabled}
            autoComplete="off"
          />
        </FormField>
      </div>
      <div className={styles.mappingActions}>
        <BlockedGroup blocked={disabled}>
          <Switch
            size="sm"
            labelSide="start"
            label={t('oauth_model_alias.alias_fork_label')}
            checked={Boolean(entry.fork)}
            onChange={(value) => onChange('fork', value)}
          />
        </BlockedGroup>
        <IconButton
          variant="danger-quiet"
          icon={<IconTrash size={16} />}
          label={t('oauth_model_alias.remove_mapping', { number: index + 1 })}
          onClick={onRemove}
          disabled={disabled || !canRemove}
        />
      </div>
    </div>
  );
}
