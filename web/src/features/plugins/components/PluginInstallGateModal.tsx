import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, FormField, KeyValue, KeyValueRow, LinkButton, TextField } from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { useAuthStore } from '@/stores';
import type { PluginStoreEntry } from '@/types';
import {
  buildRepositoryURL,
  getPluginConfirmToken,
  getPluginRepositorySlug,
  isDefaultPluginStoreSource,
  resolvePluginAssetURL,
} from '../pluginResources';
import { PluginLogo } from './PluginLogo';
import styles from './PluginInstallGateModal.module.scss';

interface PluginInstallGateModalProps {
  open: boolean;
  entry: PluginStoreEntry | null;
  isUpdate: boolean;
  installing: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

export function PluginInstallGateModal({
  open,
  entry,
  isUpdate,
  installing,
  onClose,
  onConfirm,
}: PluginInstallGateModalProps) {
  const { t } = useTranslation();
  const apiBase = useAuthStore((state) => state.apiBase);
  const [step, setStep] = useState(1);
  const [typed, setTyped] = useState('');
  const [wasOpen, setWasOpen] = useState(false);

  // Reset the gauntlet to step 1 on each fresh open. Adjusting state during render
  // (React's "you might not need an effect" guidance) avoids a setState-in-effect.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStep(1);
      setTyped('');
    }
  }

  if (!entry) return null;

  const title = entry.name || entry.id;
  const repoSlug = getPluginRepositorySlug(entry.repository);
  const repositoryURL = buildRepositoryURL(entry.repository);
  const repoLabel = repoSlug || entry.id;
  const token = getPluginConfirmToken(entry);
  const logo = resolvePluginAssetURL(entry.logo, apiBase);
  const sourceText = isDefaultPluginStoreSource(entry)
    ? t('plugin_store.cli_proxy_api_source')
    : entry.sourceUrl || entry.sourceName;
  const tokenMatches = typed.trim() === token;

  const handleClose = () => {
    if (installing) return;
    onClose();
  };

  const handleFinalConfirm = async () => {
    try {
      await onConfirm();
    } catch {
      // The caller surfaces the error via a notification; stay on this step.
    }
  };

  const identity = (
    <div className={styles.identity}>
      <PluginLogo key={logo} src={logo} />
      <h3 className={styles.name}>{title}</h3>
      {repositoryURL ? (
        <LinkButton
          variant="link"
          href={repositoryURL}
          external
          title={t('plugin_store.open_repository')}
        >
          {repoLabel}
        </LinkButton>
      ) : (
        <p className={styles.fact}>{repoLabel}</p>
      )}
      {sourceText ? (
        <p className={styles.fact}>{t('plugin_store.source_name', { source: sourceText })}</p>
      ) : null}
    </div>
  );

  let body: ReactNode;
  let footer: ReactNode;

  if (step === 1) {
    body = identity;
    footer = (
      <Button block onClick={() => setStep(2)}>
        {t('plugin_store.gate_step1_action')}
      </Button>
    );
  } else if (step === 2) {
    body = (
      <>
        {identity}
        <Callout tone="warning">{t('plugin_store.gate_warning')}</Callout>
        <ul className={styles.effects}>
          <li>{t('plugin_store.gate_effect_runs_code')}</li>
          <li>{t('plugin_store.gate_effect_no_review')}</li>
          <li>{t('plugin_store.gate_effect_restart')}</li>
        </ul>
        <Callout tone="danger" announce="off" title={t('plugin_store.gate_untrusted_alert')}>
          <KeyValue>
            <KeyValueRow label={t('plugin_store.gate_repository_label')}>
              {repoSlug || entry.repository || '—'}
            </KeyValueRow>
            <KeyValueRow label={t('plugin_store.gate_source_label')}>
              {sourceText || '—'}
            </KeyValueRow>
          </KeyValue>
        </Callout>
      </>
    );
    footer = (
      <Button block onClick={() => setStep(3)}>
        {t('plugin_store.gate_step2_action')}
      </Button>
    );
  } else {
    body = (
      <>
        {identity}
        <FormField
          label={t('plugin_store.gate_step3_prompt', { token })}
          hint={t('plugin_store.gate_step3_hint')}
        >
          <TextField
            mono
            value={typed}
            onValueChange={setTyped}
            autoComplete="off"
            disabled={installing}
          />
        </FormField>
      </>
    );
    footer = (
      <Button
        variant="danger"
        block
        onClick={() => void handleFinalConfirm()}
        disabled={!tokenMatches || installing}
        busy={installing}
      >
        {t('plugin_store.gate_step3_action')}
      </Button>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={t(isUpdate ? 'plugin_store.gate_title_update' : 'plugin_store.gate_title', {
        name: title,
      })}
      busy={installing}
      footer={footer}
    >
      <div className={styles.body}>{body}</div>
    </Dialog>
  );
}
