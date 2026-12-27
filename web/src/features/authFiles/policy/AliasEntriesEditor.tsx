import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  FormField,
  IconButton,
  IconChevronDown,
  IconChevronUp,
  IconPlus,
  IconX,
  TextField,
} from 'pergola';
import type { CredentialAliasDraft } from '@/services/api/authFilePolicyAdapter';
import { useMaskedField } from '../hooks/useMaskedField';
import styles from './AliasEntriesEditor.module.scss';

const COLLAPSED_LIMIT = 10;
const key = 'auth_files.alias_editor';

interface AliasEntriesEditorProps {
  rows: CredentialAliasDraft[];
  disabled: boolean;
  onUpdate: (idx: number, patch: Partial<CredentialAliasDraft>) => void;
  onAdd: () => void;
  onRemove: (idx: number) => void;
}

/** Edits a credential's OAuth model aliases (name, alias, display name, fork, force mapping). */
export function AliasEntriesEditor({
  rows,
  disabled,
  onUpdate,
  onAdd,
  onRemove,
}: AliasEntriesEditorProps) {
  const { t } = useTranslation();
  const { shown, hides, hint } = useMaskedField();
  const hintId = useId();
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);

  const handleAdd = () => {
    // New rows are appended; make sure the truncated list doesn't hide them.
    if (!showAll && rows.length >= COLLAPSED_LIMIT) {
      setShowAll(true);
    }
    onAdd();
  };

  const handleRemove = (removeIdx: number) => {
    setExpandedIdx((prev) => {
      if (prev === null || prev === removeIdx) return null;
      return prev > removeIdx ? prev - 1 : prev;
    });
    onRemove(removeIdx);
  };

  const visible = showAll ? rows : rows.slice(0, COLLAPSED_LIMIT);

  return (
    <div className={styles.editor}>
      {visible.map((entry, idx) => {
        const expanded = expandedIdx === idx;
        const alias = entry.alias ?? '';
        const locked = hides(entry.name) || hides(alias);
        const describedBy = (value: string) => (hides(value) ? `${hintId}-${idx}` : undefined);
        return (
          <div key={idx} className={styles.entry}>
            <div className={styles.row}>
              <TextField
                placeholder={t(`${key}.model_name`)}
                aria-label={t(`${key}.model_name`)}
                {...shown(entry.name)}
                aria-describedby={describedBy(entry.name)}
                onValueChange={(name) => onUpdate(idx, { name })}
                disabled={disabled}
              />
              <TextField
                placeholder={t('auth_files.policy_alias_name')}
                aria-label={t('auth_files.policy_alias_name')}
                required
                {...shown(alias)}
                aria-describedby={describedBy(alias)}
                onValueChange={(alias) => onUpdate(idx, { alias })}
                disabled={disabled}
              />
              <div className={styles.actions}>
                <IconButton
                  label={expanded ? t('common.collapse') : t('common.expand')}
                  icon={expanded ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
                  onClick={() => setExpandedIdx(expanded ? null : idx)}
                  aria-expanded={expanded}
                  disabled={disabled}
                />
                <IconButton
                  variant="danger-quiet"
                  label={t(`${key}.remove_model`)}
                  icon={<IconX size={16} />}
                  disabled={disabled}
                  onClick={() => handleRemove(idx)}
                />
              </div>
            </div>
            {locked ? (
              <p id={`${hintId}-${idx}`} className={styles.hint}>
                {t('common.email_hidden_field')}
              </p>
            ) : null}
            {expanded ? (
              <div className={styles.details}>
                <FormField
                  label={t('auth_files.policy_alias_display_name')}
                  hint={hint(entry.displayName ?? '')}
                >
                  <TextField
                    {...shown(entry.displayName ?? '')}
                    disabled={disabled}
                    onValueChange={(displayName) => onUpdate(idx, { displayName })}
                  />
                </FormField>
                {(['fork', 'forceMapping'] as const).map((field) => (
                  <label key={field} className={styles.checkbox}>
                    <input
                      type="checkbox"
                      checked={entry[field] === true}
                      disabled={disabled}
                      onChange={(event) => onUpdate(idx, { [field]: event.target.checked })}
                    />
                    {t(
                      field === 'fork'
                        ? 'auth_files.policy_alias_fork'
                        : 'auth_files.policy_alias_force_mapping'
                    )}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      {rows.length > COLLAPSED_LIMIT ? (
        <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
          {showAll ? t(`${key}.show_fewer`) : t(`${key}.show_all`, { count: rows.length })}
        </Button>
      ) : null}
      <Button size="sm" icon={<IconPlus size={14} />} disabled={disabled} onClick={handleAdd}>
        {t(`${key}.add_model`)}
      </Button>
    </div>
  );
}
