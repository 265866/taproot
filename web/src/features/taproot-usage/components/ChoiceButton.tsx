import { Button, IconChevronDown, Menu } from 'pergola';
import styles from '../Usage.module.scss';

/** A button that names one choice and opens a menu of the others. */
export function ChoiceButton<T extends string>({
  label,
  prefix,
  heading,
  value,
  options,
  onChange,
  block = false,
  align,
}: {
  /** What is chosen, for a screen reader. */
  label: string;
  /** Written before the choice. */
  prefix?: string;
  heading: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  block?: boolean;
  align?: 'start' | 'end';
}) {
  const chosen = options.find((option) => option.value === value)?.label ?? value;
  return (
    <Menu
      label={label}
      align={align}
      trigger={
        <Button
          size="sm"
          block={block}
          iconEnd={<IconChevronDown size={14} />}
          aria-label={`${label}: ${chosen}`}
        >
          {prefix ? <span className={styles.muted}>{prefix} </span> : null}
          {chosen}
        </Button>
      }
      items={[
        {
          kind: 'choice',
          id: 'choice',
          label: heading,
          options,
          value,
          onChange: (next) => onChange(next as T),
        },
      ]}
    />
  );
}
