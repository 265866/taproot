import { useTranslation } from 'react-i18next';
import { Button, FormField, TextField } from 'pergola';
import { makeClientId, type CodexLiveICEServerDraft } from '@/types/visualConfig';
import { FieldGrid } from '../fields/FieldPrimitives';
import { TextArea } from '@/components/TextArea';
import styles from './Blocks.module.scss';

/**
 * ICE 服务器列表。标题、说明与校验错误由外层 BlockSetting 渲染；
 * describedBy / invalid 由它传入，挂到每个内部控件上。
 */
export function CodexLiveICEServersEditor({
  value,
  disabled,
  describedBy,
  invalid = false,
  onChange,
}: {
  value: CodexLiveICEServerDraft[];
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  onChange: (next: CodexLiveICEServerDraft[]) => void;
}) {
  const { t } = useTranslation();
  const updateServer = (serverId: string, patch: Partial<CodexLiveICEServerDraft>) =>
    onChange(value.map((server) => (server.id === serverId ? { ...server, ...patch } : server)));

  return (
    <div className={styles.blockStack}>
      {value.map((server, index) => {
        const serverLabel = t('config_management.visual.additions.iceServer', {
          index: index + 1,
        });
        const removeLabel = t('config_management.visual.additions.iceRemove', {
          index: index + 1,
        });
        return (
          <div key={server.id} role="group" aria-label={serverLabel} className={styles.ruleCard}>
            <div className={styles.ruleCardHeader}>
              <span className={styles.ruleCardTitle}>{serverLabel}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={removeLabel}
                onClick={() => onChange(value.filter((item) => item.id !== server.id))}
              >
                {removeLabel}
              </Button>
            </div>
            <FormField label={t('config_management.visual.additions.iceURLs')}>
              <TextArea
                mono
                rows={3}
                value={server.urlsText}
                disabled={disabled}
                aria-invalid={invalid}
                aria-describedby={describedBy}
                onValueChange={(urlsText) => updateServer(server.id, { urlsText })}
              />
            </FormField>
            <FieldGrid>
              <FormField label={t('config_management.visual.additions.iceUsername')}>
                <TextField
                  value={server.username}
                  disabled={disabled}
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby={describedBy}
                  onValueChange={(username) => updateServer(server.id, { username })}
                />
              </FormField>
              <FormField label={t('config_management.visual.additions.iceCredential')}>
                <TextField
                  type="password"
                  value={server.credential}
                  disabled={disabled}
                  autoComplete="new-password"
                  aria-describedby={describedBy}
                  onValueChange={(credential) => updateServer(server.id, { credential })}
                />
              </FormField>
            </FieldGrid>
          </div>
        );
      })}
      <div>
        <Button
          size="sm"
          disabled={disabled}
          onClick={() =>
            onChange([...value, { id: makeClientId(), urlsText: '', username: '', credential: '' }])
          }
        >
          {t('config_management.visual.additions.iceAdd')}
        </Button>
      </div>
    </div>
  );
}
