import { useCallback, useMemo, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { Callout, FormField, Spinner, Switch, TextField } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type {
  PrefixProxyEditorField,
  PrefixProxyEditorFieldValue,
  PrefixProxyEditorState,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import {
  supportsAuthFileUsingApi,
  supportsAuthFileWebsockets,
} from '@/features/authFiles/constants';
import { MAX_CREDENTIAL_WEIGHT } from '@/utils/credentialWeight';
import { AuthFileExcludedModelsField } from './AuthFileExcludedModelsField';
import { AuthFilePolicyFields } from './AuthFilePolicyFields';
import { TextArea } from './TextArea';
import { readCredentialPolicy } from '../credentialPolicy';
import { maskCredentialSecrets } from '../secretMask';
import styles from './AuthFileDetailsForm.module.scss';

/** Fields the API boundary derives on read. The info view shows the backend's own shape only. */
const DERIVED_INFO_KEYS = [
  'successCount',
  'failureCount',
  'recentRequests',
  'runtimeOnly',
  'authIndex',
  'statusMessage',
  'modified',
  // 'email' is not listed: the backend key is already camelCase, so removing it would hide data.
  'projectId',
];

export type AuthFileDetailsFormProps = {
  disableControls: boolean;
  editor: PrefixProxyEditorState;
  /** The credential JSON with the edits applied, shown as the source preview. */
  updatedText: string;
  onChange: (field: PrefixProxyEditorField, value: PrefixProxyEditorFieldValue) => void;
  /** Asked before the routing settings link leaves the page; false keeps the user here. */
  confirmLeave: () => boolean | Promise<boolean>;
};

/** A credential's raw details and its editable fields: prefix, proxy, routing, and policy. */
export function AuthFileDetailsForm(props: AuthFileDetailsFormProps) {
  const { t } = useTranslation();
  const { mask, showEmails } = useEmailMask();
  const navigate = useNavigate();
  const { disableControls, editor, updatedText, onChange, confirmLeave } = props;
  // A field holding an email shows it masked and read-only until emails are shown.
  const hides = (value: string) => !showEmails && mask(value) !== value;
  const shown = (value: string) => (hides(value) ? mask(value) : value);
  const hiddenHint = (value: string, hint?: string) =>
    hides(value) ? t('common.email_hidden_field') : hint;
  // The raw credential holds its access and refresh tokens. Privacy mode is for screen sharing,
  // so it hides them along with the emails.
  const shownRaw = (text: string) => (showEmails ? text : maskCredentialSecrets(mask(text)));

  const handleSettingsLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      if (editor.saving) return;

      void Promise.resolve(confirmLeave()).then((ok) => {
        if (ok) void navigate('/config?field=routingStrategy');
      });
    },
    [confirmLeave, editor.saving, navigate]
  );

  const formatJsonText = (text: string) => {
    if (!text) return '';
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  };
  const previewText = formatJsonText(updatedText);
  const invalidContentPreview = editor.invalidContentPreview;
  const fileInfoText = editor.fileInfoText;
  const displayInfoText = useMemo(() => {
    if (!fileInfoText) return '';
    try {
      const parsed = JSON.parse(fileInfoText) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        DERIVED_INFO_KEYS.forEach((key) => {
          delete record[key];
        });
        return JSON.stringify(record, null, 2);
      }
    } catch {
      /* Show non-JSON text as it is. */
    }
    return fileInfoText;
  }, [fileInfoText]);

  const disabled = disableControls || editor.saving || !editor.json;
  /** A line of text that may hold an email. */
  const textField = (
    field: 'prefix' | 'proxyUrl' | 'note',
    name: string,
    hint?: string,
    placeholder?: string
  ) => (
    <FormField label={t(`auth_files.${name}_label`)} hint={hiddenHint(editor[field], hint)}>
      <TextField
        value={shown(editor[field])}
        readOnly={hides(editor[field])}
        placeholder={placeholder}
        disabled={disabled}
        onValueChange={(value) => onChange(field, value)}
      />
    </FormField>
  );
  const switchField = (field: 'disableCooling' | 'websockets' | 'usingApi', name: string) => (
    <Switch
      label={t(`auth_files.${name}_label`)}
      description={t(`auth_files.${name}_hint`)}
      checked={editor[field]}
      busy={disabled}
      onChange={(value) => onChange(field, value)}
    />
  );

  return (
    <div className={styles.editor}>
      {editor.loading ? (
        <div className={styles.loading} role="status">
          <Spinner size={14} />
          <span>{t('auth_files.prefix_proxy_loading')}</span>
        </div>
      ) : (
        <>
          {editor.error && <Callout tone="danger">{mask(editor.error)}</Callout>}
          <FormField label={t('auth_files.prefix_proxy_info_label')}>
            <TextArea mono rows={8} readOnly value={shownRaw(displayInfoText)} />
          </FormField>
          <div className={styles.field}>
            {editor.json ? (
              <FormField label={t('auth_files.prefix_proxy_source_label')}>
                <TextArea mono rows={10} readOnly value={shownRaw(previewText)} />
              </FormField>
            ) : (
              <>
                <span className={styles.label}>
                  {t('auth_files.prefix_proxy_invalid_content_label')}
                </span>
                <pre className={styles.invalidPreview}>{shownRaw(invalidContentPreview)}</pre>
              </>
            )}
            {!showEmails && (
              <p className={styles.secretsHint}>{t('auth_files.secrets_hidden_hint')}</p>
            )}
          </div>
          {editor.json && (
            <>
              {textField('prefix', 'prefix')}
              {textField('proxyUrl', 'proxy_url', undefined, t('auth_files.proxy_url_placeholder'))}
              <FormField
                label={t('auth_files.priority_label')}
                hint={t('auth_files.priority_hint')}
              >
                <TextField
                  value={editor.priority}
                  placeholder={t('auth_files.priority_placeholder')}
                  disabled={disabled}
                  onValueChange={(value) => onChange('priority', value)}
                />
              </FormField>
              <FormField
                label={t('auth_files.weight_label')}
                hint={
                  <Trans
                    i18nKey="auth_files.weight_hint"
                    components={{
                      settingsLink: (
                        <Link
                          className={styles.settingsLink}
                          to="/config?field=routingStrategy"
                          onClick={handleSettingsLinkClick}
                        />
                      ),
                    }}
                  />
                }
                error={editor.weightError ?? undefined}
              >
                <TextField
                  type="number"
                  step="1"
                  max={MAX_CREDENTIAL_WEIGHT}
                  value={editor.weight}
                  placeholder="1"
                  disabled={disabled}
                  onValueChange={(value) => onChange('weight', value)}
                />
              </FormField>
              {switchField('disableCooling', 'disable_cooling')}
              {supportsAuthFileWebsockets(editor.providerKey) &&
                switchField('websockets', 'websockets')}
              {supportsAuthFileUsingApi(editor.providerKey) && switchField('usingApi', 'using_api')}
              <AuthFileExcludedModelsField
                fileName={editor.fileName}
                provider={editor.providerKey}
                value={editor.excludedModelsText}
                disabled={disabled}
                onChange={(value) => onChange('excludedModelsText', value)}
              />
              <FormField
                label={t('auth_files.headers_label')}
                hint={hiddenHint(editor.headersText, t('auth_files.headers_hint'))}
                error={editor.headersError ? mask(editor.headersError) : undefined}
              >
                <TextArea
                  mono
                  rows={4}
                  value={shown(editor.headersText)}
                  readOnly={hides(editor.headersText)}
                  placeholder={t('auth_files.headers_placeholder')}
                  disabled={disabled}
                  onValueChange={(value) => onChange('headersText', value)}
                />
              </FormField>
              <AuthFilePolicyFields
                draft={editor.policy ?? readCredentialPolicy(editor.json)}
                disabled={disableControls || editor.saving}
                onChange={onChange}
              />
              {textField(
                'note',
                'note',
                t('auth_files.note_hint'),
                t('auth_files.note_placeholder')
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
