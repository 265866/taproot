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
  /** JSON and other code. */
  mono?: boolean;
};

/** Several lines of text or code, which Pergola has no field for. In a `FormField` it takes its label. */
export function TextArea({ onValueChange, mono = false, ...props }: TextAreaProps) {
  const field = useFieldControl();
  const describedBy =
    [field?.['aria-describedby'], props['aria-describedby']].filter(Boolean).join(' ') || undefined;
  return (
    <textarea
      spellCheck={false}
      {...field}
      {...props}
      aria-invalid={props['aria-invalid'] || field?.['aria-invalid']}
      aria-describedby={describedBy}
      className={styles.area}
      data-mono={mono || undefined}
      onChange={(event) => onValueChange?.(event.target.value)}
    />
  );
}
