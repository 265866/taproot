import { useRef, type KeyboardEvent } from 'react';
import { IconCheck } from 'pergola';
import { nextOption } from './nextOption';
import styles from './RadioList.module.scss';

interface RadioListProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** The id of the text that names the choice. */
  labelledBy: string;
  /** `boxed`: 44 px rows for the phone's dialog. `popover`: compact rows for the desktop's panel. */
  variant?: 'boxed' | 'popover';
}

/**
 * One choice as rows under each other, with a tick on the chosen one, which Pergola has no part for:
 * its `SegmentedControl` sets them side by side, and these sentences are too long for that.
 */
export function RadioList<T extends string>({
  options,
  value,
  onChange,
  labelledBy,
  variant = 'boxed',
}: RadioListProps<T>) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextOption(selected, event.key, options.length);
    if (next === null) return;
    event.preventDefault();
    buttons.current[next]?.focus();
    if (next !== selected) onChange(options[next].value);
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className={`${styles.list} ${styles[variant]}`}
      onKeyDown={onKeyDown}
    >
      {options.map((option, index) => {
        const checked = index === selected;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={styles.option}
            onClick={() => {
              if (!checked) onChange(option.value);
            }}
          >
            <span>{option.label}</span>
            {checked ? <IconCheck size={16} className={styles.tick} /> : null}
          </button>
        );
      })}
    </div>
  );
}
