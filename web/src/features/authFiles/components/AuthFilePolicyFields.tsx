import { useTranslation } from 'react-i18next';
import { Button, Callout, FormField, Select, TextField } from 'pergola';
import { AliasEntriesEditor } from '../policy/AliasEntriesEditor';
import { ErrorRulesEditor } from '../policy/ErrorRulesEditor';
import styles from './AuthFilePolicyFields.module.scss';
import {
  credentialPolicyError,
  type CredentialPolicyDraft,
  type CredentialPolicyField,
  type CredentialPolicyValues,
  type PolicyMode,
} from '../credentialPolicy';

export function AuthFilePolicyFields({
  draft,
  disabled,
  onChange,
}: {
  draft: CredentialPolicyDraft;
  disabled: boolean;
  onChange: <K extends CredentialPolicyField>(field: K, value: CredentialPolicyValues[K]) => void;
}) {
  const { t } = useTranslation();
  const error = credentialPolicyError(draft);
  const modeSelect = (field: CredentialPolicyField, name: string) => (
    <FormField
      label={t(`auth_files.policy_${name}_label`)}
      hint={t(`auth_files.policy_${name}_hint`)}
    >
      <Select<PolicyMode>
        value={draft[field].mode}
        options={[
          { value: 'inherit', label: t('auth_files.policy_inherit') },
          { value: 'custom', label: t('auth_files.policy_custom') },
        ]}
        disabled={disabled}
        onChange={(mode) => onChange(field, { ...draft[field], mode })}
      />
    </FormField>
  );
  return (
    <div className={styles.policyFields}>
      <div className={styles.policy}>
        {modeSelect('requestRetry', 'retry')}
        {draft.requestRetry.mode === 'custom' && (
          <FormField
            label={t('auth_files.policy_retry_count')}
            error={error === 'auth_files.policy_retry_invalid' ? t(error) : undefined}
          >
            <TextField
              type="number"
              min={0}
              step={1}
              value={draft.requestRetry.value}
              disabled={disabled}
              onValueChange={(value) => onChange('requestRetry', { ...draft.requestRetry, value })}
            />
          </FormField>
        )}
      </div>
      {(['modelAliases', 'errorRules'] as const).map((field) => {
        const key = field === 'modelAliases' ? 'aliases' : 'rules';
        const policy = draft[field];
        return (
          <div className={styles.policy} key={field}>
            {modeSelect(field, key)}
            {policy.mode === 'custom' &&
              (policy.rows === null ? (
                <>
                  <p>{t('auth_files.policy_unsupported')}</p>
                  <Button
                    disabled={disabled}
                    onClick={() => onChange(field, { mode: 'custom', rows: [] })}
                  >
                    {t('auth_files.policy_replace')}
                  </Button>
                </>
              ) : field === 'modelAliases' ? (
                <AliasEntriesEditor
                  rows={draft.modelAliases.rows ?? []}
                  disabled={disabled}
                  onUpdate={(index, patch) =>
                    onChange('modelAliases', {
                      mode: 'custom',
                      rows: draft.modelAliases.rows!.map((row, i) =>
                        i === index ? { ...row, ...patch } : row
                      ),
                    })
                  }
                  onAdd={() =>
                    onChange('modelAliases', {
                      mode: 'custom',
                      rows: [...draft.modelAliases.rows!, { name: '', alias: '' }],
                    })
                  }
                  onRemove={(index) =>
                    onChange('modelAliases', {
                      mode: 'custom',
                      rows: draft.modelAliases.rows!.filter((_, i) => i !== index),
                    })
                  }
                />
              ) : (
                <ErrorRulesEditor
                  rules={draft.errorRules.rows ?? []}
                  disabled={disabled}
                  onChange={(rows) => onChange('errorRules', { mode: 'custom', rows })}
                />
              ))}
          </div>
        );
      })}
      {error && (
        <Callout tone="danger" look="line">
          {t(error)}
        </Callout>
      )}
    </div>
  );
}
