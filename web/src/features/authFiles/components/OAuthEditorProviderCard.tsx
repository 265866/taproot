import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Combobox, Section } from 'pergola';
import { IconNetwork } from '@/components/ui/icons';
import { useThemeStore } from '@/stores';
import { getAuthFileIcon, getTypeLabel, normalizeProviderKey } from '../constants';
import styles from './OAuthEditor.module.scss';

interface OAuthEditorProviderCardProps {
  provider: string;
  options: string[];
  onChange: (provider: string) => void;
  disabled: boolean;
  translationPrefix: 'oauth_excluded' | 'oauth_model_alias';
}

export function OAuthEditorProviderCard({
  provider,
  options,
  onChange,
  disabled,
  translationPrefix,
}: OAuthEditorProviderCardProps) {
  const { t } = useTranslation();
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  // Typing only edits a draft. A provider change refetches its catalog and replaces the rows, so
  // it applies when the user picks a suggestion, presses Enter, or leaves the field.
  const [draft, setDraft] = useState<string | null>(null);
  // A provider button is being pressed with the mouse or a finger, and commits its own value.
  const isPressingOption = useRef(false);

  const commit = (value: string) => {
    setDraft(null);
    if (value !== provider) onChange(value);
  };

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    // Suggestions render in a portal but bubble here. Keep focus in the field so picking one does
    // not first commit the half-typed text on blur.
    if ((event.target as Element).tagName !== 'INPUT') event.preventDefault();
  };

  const handleBlur = () => {
    if (draft === null) return;
    // The Tab key goes to the buttons too, but only leaves the field.
    if (isPressingOption.current) setDraft(null);
    else commit(draft);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Enter on a suggestion picks it, and the field has taken that key.
    if (event.key === 'Enter' && !event.defaultPrevented) commit(draft ?? provider);
  };

  return (
    <Section
      title={t(`${translationPrefix}.provider_label`)}
      caption={t(`${translationPrefix}.provider_hint`)}
      frame="padded"
    >
      <div className={styles.provider}>
        <div
          className={styles.providerField}
          onMouseDown={handleMouseDown}
          onKeyDown={handleKeyDown}
          onFocus={() => (isPressingOption.current = false)}
          onBlur={handleBlur}
        >
          <Combobox
            mode="free"
            label={t(`${translationPrefix}.provider_label`)}
            placeholder={t(`${translationPrefix}.provider_placeholder`)}
            value={draft ?? provider}
            onChange={setDraft}
            onPick={(option) => commit(option.value)}
            options={options.map((option) => ({ value: option, label: option }))}
            disabled={disabled}
          />
        </div>
        {options.length > 0 && (
          <div
            className={styles.providerOptions}
            onPointerDown={(event) => {
              isPressingOption.current = (event.target as Element).closest('button') !== null;
            }}
            role="group"
            aria-label={t(`${translationPrefix}.provider_label`)}
          >
            {options.map((option) => {
              const icon = getAuthFileIcon(option, resolvedTheme);
              return (
                <Button
                  key={option}
                  size="sm"
                  icon={
                    icon ? (
                      <img className={styles.providerIcon} src={icon} alt="" />
                    ) : (
                      <IconNetwork size={14} aria-hidden="true" />
                    )
                  }
                  pressed={normalizeProviderKey(provider) === normalizeProviderKey(option)}
                  onClick={() => commit(option)}
                  disabled={disabled}
                >
                  {getTypeLabel(t, option)}
                </Button>
              );
            })}
          </div>
        )}
      </div>
    </Section>
  );
}
