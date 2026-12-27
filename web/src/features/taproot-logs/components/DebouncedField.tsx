import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, IconX, SearchField, TextField } from 'pergola';
import { MaskedValueChip } from '@/components/common/MaskedValueChip';
import { useMaskableField, type MaskableField } from '../hooks/useMaskableField';
import styles from './RequestLogFilters.module.scss';

const DEBOUNCE_MS = 300;

interface FieldProps {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder: string;
}

/** A text field that reports after typing pauses, and at once on Enter or blur. */
export function DebouncedField({
  value,
  onCommit,
  label,
  placeholder,
  suggestions,
  field,
}: FieldProps & { suggestions?: readonly string[]; field?: MaskableField }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (draft === value) return;
    const timer = window.setTimeout(() => onCommit(draft), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, value, onCommit]);
  const clear = () => {
    setDraft('');
    onCommit('');
  };
  return (
    <div {...field?.fieldProps}>
      <TextField
        size="sm"
        value={draft}
        onValueChange={setDraft}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onCommit(draft);
          if (event.key === 'Escape' && draft) clear();
        }}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
        }}
        autoFocus={field?.autoFocus}
        aria-label={label}
        placeholder={placeholder}
        suggestions={suggestions}
        spellCheck={false}
        autoComplete="off"
        suffix={
          draft ? (
            <IconButton
              size="sm"
              label={t('taproot_logs.filters.clear_field', { field: label })}
              icon={<IconX size={14} />}
              {...(field?.clearButtonProps(clear) ?? { onClick: clear })}
            />
          ) : undefined
        }
      />
    </div>
  );
}

/**
 * A field whose value can hold an email, shown masked while emails are hidden. `search` is the
 * page's main one.
 */
export function MaskableField({ search = false, ...props }: FieldProps & { search?: boolean }) {
  const field = useMaskableField(props.value);
  const input = useRef<HTMLInputElement>(null);
  const { masked, autoFocus } = field;
  useEffect(() => {
    if (search && !masked && autoFocus) input.current?.focus();
  }, [search, masked, autoFocus]);
  if (masked) {
    return (
      <MaskedValueChip
        value={props.value}
        label={props.label}
        onClear={field.clearToInput(() => props.onCommit(''))}
      />
    );
  }
  if (!search) return <DebouncedField {...props} field={field} />;
  return (
    <div className={styles.search} {...field.fieldProps}>
      <SearchField
        ref={input}
        size="sm"
        value={props.value}
        onChange={props.onCommit}
        settle={DEBOUNCE_MS}
        label={props.label}
        placeholder={props.placeholder}
      />
    </div>
  );
}
