import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  CopyButton,
  FormField,
  IconExternalLink,
  LineClamp,
  Skeleton,
  Spinner,
  StatusDot,
  TextField,
} from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ProviderFlowState } from '../hooks/useOAuthFlows';
import { resolveFlowView, splitAuthUrl, type FlowView } from '../flowView';
import { callbackExampleFromAuthUrl } from '../callbackUrl';
import { BrandGlyph } from './BrandGlyph';
import styles from './OAuthFlowDialog.module.scss';

export interface DialogHeading {
  title: string;
  caption: string;
  icon: string;
}

export interface OAuthFlowDialogProps {
  open: boolean;
  providerId: string;
  heading: DialogHeading;
  state: ProviderFlowState;
  /** 提供商专属文案：`auth_login.<id>_<suffix>` 或插件模板。 */
  text: (suffix: string) => string;
  supportsCallback: boolean;
  /**
   * The provider redirects to a localhost listener inside the server, which the browser cannot
   * reach, so built-in sign-ins finish only when the user pastes that address. A plugin may not.
   */
  callbackRequired: boolean;
  onStart: () => void;
  onCallbackChange: (value: string) => void;
  onCallbackSubmit: () => void;
  onDone: () => void;
  onClose: () => void;
  /** Once it has finished closing, so a view it resets is never seen on its way out. */
  onClosed?: () => void;
}

export function OAuthFlowDialog(props: OAuthFlowDialogProps) {
  const { t } = useTranslation();
  const { open, heading, state, onStart, onDone, onClose, onClosed } = props;
  const view = resolveFlowView(state);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      title={heading.title}
      description={heading.caption}
      icon={<BrandGlyph src={heading.icon} size={22} />}
      status={view === 'flow' ? <FlowStatusBar {...props} /> : undefined}
      footer={
        view === 'success' ? (
          <>
            <Button onClick={onDone}>{t('auth_login.done')}</Button>
            <Button variant="primary" onClick={onStart}>
              {t('auth_login.login_another_account')}
            </Button>
          </>
        ) : undefined
      }
    >
      <FlowContent {...props} />
    </Dialog>
  );
}

/** What the dialog says for the sign-in's state. */
export function FlowContent(props: OAuthFlowDialogProps) {
  const { t } = useTranslation();
  const view = resolveFlowView(props.state);
  if (view === 'success') {
    return (
      <Callout tone="ok" announce="soon" title={props.text('oauth_status_success')}>
        {t('auth_login.success_saved_hint')}
      </Callout>
    );
  }
  return <FlowBody {...props} view={view} />;
}

function FlowBody(props: OAuthFlowDialogProps & { view: Exclude<FlowView, 'success'> }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { view, state, text, onStart } = props;
  const hint = <p className={styles.hint}>{text('oauth_hint')}</p>;

  if (view !== 'flow') {
    return (
      <div className={styles.stack}>
        {hint}
        {view === 'failed' && (
          <Callout tone="danger">
            {text('oauth_status_error')} {mask(state.error || '')}
          </Callout>
        )}
        <div>
          <Button variant="primary" onClick={onStart}>
            {view === 'failed' ? t('auth_login.restart_login') : text('oauth_button')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.stack}>
      {hint}
      <ol className={styles.steps}>
        <OpenStep {...props} />
        {state.userCode && (
          <Step title={t('auth_login.step_enter_device_code')}>
            <div className={styles.codeRow}>
              <output className={styles.code} aria-label={t('auth_login.device_code_label')}>
                {state.userCode}
              </output>
              <CopyButton
                value={state.userCode}
                label={t('auth_login.device_code_copy')}
                showLabel
              />
            </div>
          </Step>
        )}
        {props.supportsCallback && <CallbackStep {...props} />}
      </ol>
    </div>
  );
}

/** One numbered step. A step that is a field brings its own label instead of a title. */
function Step({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <li className={styles.step}>
      <div className={styles.stepBody}>
        {title && <span className={styles.stepTitle}>{title}</span>}
        {children}
      </div>
    </li>
  );
}

function OpenStep({ state, text }: OAuthFlowDialogProps) {
  const { t } = useTranslation();
  const url = state.url;
  const parts = url ? splitAuthUrl(url) : null;

  return (
    <Step title={t('auth_login.step_open_auth_page')}>
      <div className={styles.url} aria-busy={!url}>
        {parts ? (
          <div className={styles.urlText}>
            <LineClamp lines={2}>
              <b>{parts.host}</b>
              {parts.rest}
            </LineClamp>
          </div>
        ) : (
          <>
            <Skeleton height={14} width="80%" />
            <span className="pg-sr-only">{t('auth_login.generating_link')}</span>
          </>
        )}
        {url && <CopyButton size="sm" value={url} label={text('copy_link')} />}
      </div>
      <div>
        <Button
          variant="primary"
          iconEnd={<IconExternalLink size={14} />}
          disabled={!url}
          onClick={() => url && window.open(url, '_blank', 'noopener,noreferrer')}
        >
          {text('open_link')}
        </Button>
      </div>
    </Step>
  );
}

function CallbackStep({
  providerId,
  state,
  callbackRequired,
  onCallbackChange,
  onCallbackSubmit,
}: OAuthFlowDialogProps) {
  const { t } = useTranslation();
  const feedbackId = useId();
  const { mask } = useEmailMask();
  const isXai = providerId === 'xai';
  const disabled = !state.url;
  const placeholder = isXai
    ? t('auth_login.xai_callback_placeholder')
    : (callbackExampleFromAuthUrl(state.url) ?? t('auth_login.oauth_callback_placeholder'));

  const feedback = state.callbackValidation
    ? { tone: 'danger' as const, message: state.callbackValidation }
    : state.callbackStatus === 'error'
      ? {
          tone: 'danger' as const,
          message: `${t('auth_login.oauth_callback_status_error')} ${mask(state.callbackError || '')}`,
        }
      : state.callbackStatus === 'success' && state.status === 'waiting'
        ? { tone: 'ok' as const, message: t('auth_login.oauth_callback_status_success') }
        : null;

  return (
    <Step>
      <form
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          onCallbackSubmit();
        }}
      >
        <FormField
          label={t(isXai ? 'auth_login.xai_callback_label' : 'auth_login.oauth_callback_label')}
          tag={t(callbackRequired ? 'auth_login.required_step' : 'auth_login.optional_step')}
          hint={t(isXai ? 'auth_login.xai_callback_hint' : 'auth_login.oauth_callback_hint')}
        >
          <TextField
            mono
            value={state.callbackUrl || ''}
            onValueChange={onCallbackChange}
            placeholder={placeholder}
            disabled={disabled}
            autoComplete="off"
            invalid={feedback?.tone === 'danger'}
            aria-describedby={feedback ? feedbackId : undefined}
          />
        </FormField>
        {feedback && (
          <div id={feedbackId}>
            <Callout
              look="line"
              tone={feedback.tone}
              announce={feedback.tone === 'danger' ? 'now' : 'soon'}
            >
              {feedback.message}
            </Callout>
          </div>
        )}
        <div>
          <Button type="submit" disabled={disabled} busy={state.callbackSubmitting}>
            {t('auth_login.oauth_callback_button')}
          </Button>
        </div>
      </form>
    </Step>
  );
}

function FlowStatusBar({ state, text, onStart }: OAuthFlowDialogProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const failed = state.status === 'error';
  const generating = !failed && !state.url;
  const reconnecting = !failed && !generating && state.reconnecting;

  return (
    <div className={styles.statusBar}>
      <p className={styles.statusText} role="status" aria-live="polite">
        <span className={styles.statusMark}>
          {generating ? (
            <Spinner size={13} />
          ) : (
            <StatusDot tone={failed ? 'danger' : 'neutral'} pulse={!failed} />
          )}
        </span>
        <span>
          {generating
            ? t('auth_login.generating_link')
            : failed
              ? `${text('oauth_status_error')} ${mask(state.error || '')}`
              : reconnecting
                ? t('auth_login.reconnecting')
                : text('oauth_status_waiting')}
        </span>
      </p>
      {failed ? (
        <Button size="sm" onClick={onStart}>
          {t('auth_login.restart_login')}
        </Button>
      ) : (
        <span className={styles.statusAside}>{t('auth_login.waiting_background_hint')}</span>
      )}
    </div>
  );
}
