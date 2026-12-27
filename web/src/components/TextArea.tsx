import type { Ref, TextareaHTMLAttributes } from 'react';
import { useFieldControl } from 'pergola';
import styles from './TextArea.module.scss';

type TextAreaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'onChange' | 'className'
> & {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onValueChange?: (value: string) => void;
  /** JSON, rules and other code. */
  mono?: boolean;
  /** As tall as its text, and never shorter than `rows`. */
  autoSize?: boolean;
};

/**
 * Several lines of text or code, which Pergola has no field for. In a `FormField` it takes its label,
 * and it is described by the field's hint or error and by what the caller names.
 */
export function TextArea({
  onValueChange,
  mono = false,
  autoSize = false,
  rows = 3,
  ...props
}: TextAreaProps) {
  const field = useFieldControl();
  const describedBy =
    [field?.['aria-describedby'], props['aria-describedby']].filter(Boolean).join(' ') || undefined;
  return (
    <textarea
      spellCheck={false}
      {...field}
      {...props}
      rows={rows}
      aria-invalid={props['aria-invalid'] || field?.['aria-invalid']}
      aria-describedby={describedBy}
      className={styles.area}
      data-mono={mono || undefined}
      data-auto-size={autoSize || undefined}
      onChange={(event) => onValueChange?.(event.target.value)}
    />
  );
}
