import { IconCheck } from 'pergola';
import styles from './AccountCheckbox.module.scss';

/** Chooses an account for the batch bar. Pergola has a switch, which would turn the account on. */
export function AccountCheckbox({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  className?: string;
}) {
  return (
    <label className={[styles.root, className].filter(Boolean).join(' ')}>
      <input
        className={styles.input}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
      />
      <span className={styles.box}>{checked ? <IconCheck size={14} /> : null}</span>
    </label>
  );
}
