import { IconCheck } from 'pergola';
import styles from './AccountCheckbox.module.scss';

/** Chooses an account for the batch bar. Pergola has a switch, which would turn the account on. */
export function AccountCheckbox({
  checked,
  onChange,
  label,
  disabled = false,
  className,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-disabled={disabled || undefined}
    >
      <input
        className={styles.input}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        disabled={disabled}
      />
      <span className={styles.box}>{checked ? <IconCheck size={14} /> : null}</span>
    </label>
  );
}
