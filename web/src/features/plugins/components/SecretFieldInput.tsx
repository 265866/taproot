import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, IconEye, IconEyeOff, TextField, useFieldControl } from 'pergola';

interface SecretFieldInputProps {
  /** The field's name, for the button's own. */
  name: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
}

/** A masked text input with a button that shows the value, because a name-based guess can be wrong. */
export function SecretFieldInput({ name, ...props }: SecretFieldInputProps) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const field = useFieldControl();
  return (
    <TextField
      {...props}
      type={visible ? 'text' : 'password'}
      autoComplete="off"
      suffix={
        <IconButton
          size="sm"
          icon={visible ? <IconEyeOff size={14} /> : <IconEye size={14} />}
          label={t('plugin_management.show_value', { name })}
          title={t(visible ? 'plugin_management.hide_value' : 'plugin_management.show_value', {
            name,
          })}
          pressed={visible}
          aria-controls={field?.id}
          onClick={() => setVisible((current) => !current)}
        />
      }
    />
  );
}
