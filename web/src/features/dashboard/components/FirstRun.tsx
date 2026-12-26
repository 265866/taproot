import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CodeBlock,
  CodeText,
  CopyButton,
  IconCheck,
  LinkButton,
  StatusDot,
  StatusLabel,
} from 'pergola';
import {
  addressHint,
  claudeCodeSnippet,
  codexSnippet,
  exampleAddress,
  setupSteps,
  type FirstRunFacts,
  type SetupStep,
} from '../model/firstRun';
import { accessLink, accountsLink, signInLink } from '../model/links';
import { providerColor } from '../model/providers';
import styles from './FirstRun.module.scss';

interface FirstRunProps {
  facts: FirstRunFacts;
  /** The guard is off: every caller already reaches the dashboard. */
  guardOff: boolean;
  /** The server's address as this browser reaches it. */
  baseUrl: string;
  /** A caveat for that address; see `addressHint`. */
  hint: ReturnType<typeof addressHint>;
}

/** The page before the first account and request: three steps that tick themselves off. */
export function FirstRun({ facts, guardOff, baseUrl, hint }: FirstRunProps) {
  const { t } = useTranslation();
  return (
    <ol className={styles.steps} aria-label={t('dashboard.setup.steps_label')}>
      {setupSteps(facts).map((step, index) => {
        const done = step.state === 'done';
        return (
          <Step key={step.id} step={step} number={index + 1}>
            {step.id === 'account' ? <AccountStep done={done} /> : null}
            {step.id === 'client' ? <ClientStep done={done} baseUrl={baseUrl} hint={hint} /> : null}
            {step.id === 'devices' ? <DevicesStep done={done} guardOff={guardOff} /> : null}
          </Step>
        );
      })}
    </ol>
  );
}

function Step({
  step,
  number,
  children,
}: {
  step: SetupStep;
  number: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const done = step.state === 'done';
  return (
    <li
      className={styles.step}
      data-state={step.state}
      aria-current={step.state === 'current' ? 'step' : undefined}
    >
      <span className={styles.number} aria-hidden="true">
        {done ? <IconCheck size={14} /> : number}
      </span>
      <div className={styles.body}>
        <h2 className={styles.title}>
          {t(`dashboard.setup.${step.id}_title`)}
          <StatusLabel tone={done ? 'ok' : 'neutral'} look="pill">
            {t(done ? 'dashboard.setup.done' : 'dashboard.setup.pending')}
          </StatusLabel>
        </h2>
        {children}
      </div>
    </li>
  );
}

function AccountStep({ done }: { done: boolean }) {
  const { t } = useTranslation();
  if (done) {
    return (
      <>
        <p className={styles.text}>{t('dashboard.setup.account_done')}</p>
        <div className={styles.actions}>
          <LinkButton size="sm" variant="link" arrow href={accountsLink()}>
            {t('dashboard.setup.open_accounts')}
          </LinkButton>
        </div>
      </>
    );
  }
  return (
    <>
      <p className={styles.text}>
        {t('dashboard.setup.account_text_before')}
        <CodeText>localhost</CodeText>
        {t('dashboard.setup.account_text_after')}
      </p>
      <div className={styles.actions}>
        <LinkButton
          variant="primary"
          size="sm"
          icon={<StatusDot color={providerColor('claude')} />}
          href={signInLink('claude')}
        >
          {t('dashboard.setup.sign_in_claude')}
        </LinkButton>
        <LinkButton
          size="sm"
          icon={<StatusDot color={providerColor('codex')} />}
          href={signInLink('codex')}
        >
          {t('dashboard.setup.sign_in_codex')}
        </LinkButton>
      </div>
    </>
  );
}

function ClientStep({
  done,
  baseUrl,
  hint,
}: {
  done: boolean;
  baseUrl: string;
  hint: FirstRunProps['hint'];
}) {
  const { t } = useTranslation();
  return (
    <>
      <p className={styles.text}>
        {t(done ? 'dashboard.setup.client_done' : 'dashboard.setup.client_text')}
      </p>
      {hint ? (
        <p className={styles.hint}>
          {t(`dashboard.setup.address_${hint}`, { example: exampleAddress(baseUrl) })}
        </p>
      ) : null}
      <div className={styles.snippets}>
        <Snippet title={t('dashboard.setup.claude_code_title')} code={claudeCodeSnippet(baseUrl)} />
        <Snippet title={t('dashboard.setup.codex_title')} code={codexSnippet(baseUrl)} />
      </div>
    </>
  );
}

function DevicesStep({ done, guardOff }: { done: boolean; guardOff: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <p className={styles.text}>
        {t(
          guardOff
            ? 'dashboard.setup.devices_guard_off'
            : done
              ? 'dashboard.setup.devices_done'
              : 'dashboard.setup.devices_text'
        )}
      </p>
      {guardOff ? null : (
        <div className={styles.actions}>
          <LinkButton size="sm" variant="link" arrow href={accessLink()}>
            {t('dashboard.setup.open_access')}
          </LinkButton>
        </div>
      )}
    </>
  );
}

/** The block's own copy button cannot say which of the two snippets it copies. */
function Snippet({ title, code }: { title: string; code: string }) {
  const { t } = useTranslation();
  return (
    <figure className={styles.snippet}>
      <figcaption className={styles.snippetHead}>
        {title}
        <CopyButton size="sm" value={code} label={t('dashboard.setup.copy_label', { title })} />
      </figcaption>
      <CodeBlock code={code} copy={false} />
    </figure>
  );
}
