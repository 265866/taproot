import type { Ref, TextareaHTMLAttributes } from 'react';
import { useFieldControl } from 'pergola';
import styles from './TextArea.module.scss';

type TextAreaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'onChange' | 'className'
> & {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onValueChange: (value: string) => void;
  /** As tall as its text, and never shorter than `rows`. */
  autoSize?: boolean;
};

/** Several lines of text or code, which Pergola has no field for. In a `FormField` it takes its label. */
export function TextArea({ onValueChange, autoSize = false, ...props }: TextAreaProps) {
  const field = useFieldControl();
  return (
    <textarea
      spellCheck={false}
      {...field}
      {...props}
      className={styles.area}
      data-auto-size={autoSize || undefined}
      onChange={(event) => onValueChange(event.target.value)}
    />
  );
}
