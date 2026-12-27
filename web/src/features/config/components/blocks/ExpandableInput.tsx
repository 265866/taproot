import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, IconChevronDown, IconChevronUp, TextField } from 'pergola';
import { TextArea } from '@/components/TextArea';
import styles from './Blocks.module.scss';

/** Minimum character count before the expand/collapse toggle appears. */
const EXPAND_THRESHOLD = 30;

/** A one-line field that opens into a box as tall as its text, to read a long value whole. */
export function ExpandableInput({
  value,
  placeholder,
  ariaLabel,
  disabled,
  onChange,
}: {
  value: string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  onChange: (nextValue: string) => void;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // These are single-line identifiers and paths, and a line break in one would break the YAML.
  const change = (next: string) => onChange(next.replace(/[\r\n]/g, ''));

  return (
    <div className={styles.expandable}>
      {collapsed ? (
        <TextField
          mono
          placeholder={placeholder}
          aria-label={ariaLabel}
          value={value}
          onValueChange={change}
          disabled={disabled}
        />
      ) : (
        <TextArea
          mono
          ref={textareaRef}
          autoSize
          rows={2}
          placeholder={placeholder}
          aria-label={ariaLabel}
          value={value}
          onValueChange={change}
          disabled={disabled}
        />
      )}
      {!collapsed || value.length > EXPAND_THRESHOLD ? (
        <IconButton
          icon={collapsed ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
          label={t(collapsed ? 'common.expand' : 'common.collapse')}
          disabled={disabled}
          onClick={() => {
            setCollapsed(!collapsed);
            if (collapsed) requestAnimationFrame(() => textareaRef.current?.focus());
          }}
        />
      ) : null}
    </div>
  );
}
