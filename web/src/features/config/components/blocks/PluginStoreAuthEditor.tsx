import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, FieldGroup, FormField, Select, TextField } from 'pergola';
import type {
  PluginStoreAuthApplyTo,
  PluginStoreAuthRule,
  PluginStoreAuthType,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import { FieldGrid } from '../fields/FieldPrimitives';
import { ExpandableInput } from './ExpandableInput';
import styles from './Blocks.module.scss';

const PLUGIN_STORE_AUTH_TYPE_OPTIONS: Array<{ value: PluginStoreAuthType; labelKey: string }> = [
  { value: 'bearer', labelKey: 'config_management.visual.sections.system.store_auth_type_bearer' },
  {
    value: 'github-token',
    labelKey: 'config_management.visual.sections.system.store_auth_type_github_token',
  },
  { value: 'basic', labelKey: 'config_management.visual.sections.system.store_auth_type_basic' },
  { value: 'header', labelKey: 'config_management.visual.sections.system.store_auth_type_header' },
  { value: 'none', labelKey: 'config_management.visual.sections.system.store_auth_type_none' },
];

const PLUGIN_STORE_AUTH_APPLY_TO_OPTIONS: Array<{
  value: PluginStoreAuthApplyTo;
  labelKey: string;
}> = [
  {
    value: 'registry',
    labelKey: 'config_management.visual.sections.system.store_auth_apply_registry',
  },
  {
    value: 'metadata',
    labelKey: 'config_management.visual.sections.system.store_auth_apply_metadata',
  },
  {
    value: 'artifact',
    labelKey: 'config_management.visual.sections.system.store_auth_apply_artifact',
  },
];

const createPluginStoreAuthRule = (): PluginStoreAuthRule => ({
  id: makeClientId(),
  match: '',
  applyTo: [],
  type: 'bearer',
  tokenEnv: '',
  usernameEnv: '',
  passwordEnv: '',
  headerName: '',
  headerValueEnv: '',
  allowInsecure: false,
});

export const PluginStoreAuthEditor = memo(function PluginStoreAuthEditor({
  value,
  disabled,
  onChange,
}: {
  value: PluginStoreAuthRule[];
  disabled?: boolean;
  onChange: (next: PluginStoreAuthRule[]) => void;
}) {
  const { t } = useTranslation();

  const updateRule = (id: string, patch: Partial<PluginStoreAuthRule>) => {
    onChange(value.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  };
  const addRule = () => onChange([...value, createPluginStoreAuthRule()]);
  const removeRule = (id: string) => onChange(value.filter((rule) => rule.id !== id));
  const toggleApplyTo = (rule: PluginStoreAuthRule, kind: PluginStoreAuthApplyTo) => {
    const nextApplyTo = rule.applyTo.includes(kind)
      ? rule.applyTo.filter((item) => item !== kind)
      : [...rule.applyTo, kind];
    updateRule(rule.id, { applyTo: nextApplyTo });
  };

  return (
    <div className={styles.blockStack}>
      {value.length === 0 ? (
        <p className={styles.emptyText}>
          {t('config_management.visual.sections.system.store_auth_empty')}
        </p>
      ) : null}
      {value.map((rule) => {
        const usesToken = rule.type === 'bearer' || rule.type === 'github-token';
        const usesBasic = rule.type === 'basic';
        const usesHeader = rule.type === 'header';
        return (
          <div key={rule.id} className={styles.ruleCard}>
            <div className={styles.ruleCardHeader}>
              <strong className={styles.ruleCardTitle}>
                {rule.match || t('config_management.visual.sections.system.store_auth_rule')}
              </strong>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => removeRule(rule.id)}
                disabled={disabled}
              >
                {t('config_management.visual.common.delete')}
              </Button>
            </div>
            <FieldGrid>
              <FormField label={t('config_management.visual.sections.system.store_auth_match')}>
                <ExpandableInput
                  value={rule.match}
                  placeholder="https://api.github.com/repos/owner/repo/releases/"
                  disabled={disabled}
                  onChange={(match) => updateRule(rule.id, { match })}
                />
              </FormField>
              <FormField label={t('config_management.visual.sections.system.store_auth_type')}>
                <Select
                  value={rule.type}
                  options={PLUGIN_STORE_AUTH_TYPE_OPTIONS.map((option) => ({
                    value: option.value,
                    label: t(option.labelKey),
                  }))}
                  disabled={disabled}
                  onChange={(type) => updateRule(rule.id, { type: type as PluginStoreAuthType })}
                />
              </FormField>
            </FieldGrid>

            <FieldGroup
              legend={t('config_management.visual.sections.system.store_auth_apply_to')}
              hint={t('config_management.visual.sections.system.store_auth_apply_to_hint')}
              direction="row"
            >
              {PLUGIN_STORE_AUTH_APPLY_TO_OPTIONS.map((option) => (
                <label key={option.value} className={styles.checkbox}>
                  <input
                    type="checkbox"
                    checked={rule.applyTo.includes(option.value)}
                    disabled={disabled}
                    onChange={() => toggleApplyTo(rule, option.value)}
                  />
                  {t(option.labelKey)}
                </label>
              ))}
            </FieldGroup>

            {usesToken ? (
              <FormField label={t('config_management.visual.sections.system.store_auth_token_env')}>
                <TextField
                  mono
                  value={rule.tokenEnv}
                  placeholder="CLIPROXY_PLUGIN_STORE_TOKEN"
                  disabled={disabled}
                  onValueChange={(tokenEnv) => updateRule(rule.id, { tokenEnv })}
                />
              </FormField>
            ) : null}

            {usesBasic ? (
              <FieldGrid>
                <FormField
                  label={t('config_management.visual.sections.system.store_auth_username_env')}
                >
                  <TextField
                    mono
                    value={rule.usernameEnv}
                    disabled={disabled}
                    onValueChange={(usernameEnv) => updateRule(rule.id, { usernameEnv })}
                  />
                </FormField>
                <FormField
                  label={t('config_management.visual.sections.system.store_auth_password_env')}
                >
                  <TextField
                    mono
                    value={rule.passwordEnv}
                    disabled={disabled}
                    onValueChange={(passwordEnv) => updateRule(rule.id, { passwordEnv })}
                  />
                </FormField>
              </FieldGrid>
            ) : null}

            {usesHeader ? (
              <FieldGrid>
                <FormField
                  label={t('config_management.visual.sections.system.store_auth_header_name')}
                >
                  <TextField
                    mono
                    value={rule.headerName}
                    placeholder="X-Plugin-Token"
                    disabled={disabled}
                    onValueChange={(headerName) => updateRule(rule.id, { headerName })}
                  />
                </FormField>
                <FormField
                  label={t('config_management.visual.sections.system.store_auth_header_value_env')}
                >
                  <TextField
                    mono
                    value={rule.headerValueEnv}
                    disabled={disabled}
                    onValueChange={(headerValueEnv) => updateRule(rule.id, { headerValueEnv })}
                  />
                </FormField>
              </FieldGrid>
            ) : null}

            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={rule.allowInsecure}
                disabled={disabled}
                onChange={(event) => updateRule(rule.id, { allowInsecure: event.target.checked })}
              />
              <span>{t('config_management.visual.sections.system.store_auth_allow_insecure')}</span>
            </label>
          </div>
        );
      })}
      <div className={styles.actionRow}>
        <Button size="sm" onClick={addRule} disabled={disabled}>
          {t('config_management.visual.sections.system.store_auth_add')}
        </Button>
      </div>
    </div>
  );
});
