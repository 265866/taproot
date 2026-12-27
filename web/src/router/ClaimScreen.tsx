import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, TextField } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import { CLAIM_CODE_LENGTH, formatClaimInput, submitClaim } from './claimCode';
import { Door } from './Door';
import styles from './Door.module.scss';

/** Where the code is, by how taproot runs: the examples' container name, or the systemd unit. */
const LOG_COMMANDS = [
  "podman logs taproot 2>&1 | grep 'setup code'",
  "docker logs taproot 2>&1 | grep 'setup code'",
  "sudo journalctl -u taproot | grep 'setup code'",
];

const SLOT = '\u0000';

/** Puts `node` where the slot was in a translated sentence, so server text is never markup. */
function withSlot(sentence: string, node: ReactNode) {
  const [before, ...rest] = sentence.split(SLOT);
  return (
    <>
      {before}
      {node}
      {rest.join('')}
    </>
  );
}

interface ClaimScreenProps {
  /** The visiting device's name, as the guard names it. */
  node: string;
  claim: (code: string) => Promise<unknown>;
  onClaimed: () => void;
}

/**
 * The connection gate while the server is unclaimed: no device has Admin, and the visiting
 * tailnet device can become the first admin with the setup code from taproot's log.
 */
export function ClaimScreen({ node, claim, onClaimed }: ClaimScreenProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const complete = code.replace('-', '').length === CLAIM_CODE_LENGTH;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!complete || pending) return;
    setPending(true);
    setError(null);
    const failure = await submitClaim(code, claim, t);
    if (failure === null) {
      onClaimed();
      return;
    }
    setError(failure);
    setPending(false);
  };

  return (
    <Door title={t('connection_gate.claim_title')}>
      <p>{withSlot(t('connection_gate.claim_body', { node: SLOT }), <strong>{node}</strong>)}</p>
      <form className={styles.body} onSubmit={(event) => void submit(event)}>
        <TextField
          mono
          className={styles.code}
          value={code}
          onValueChange={(value) => setCode(formatClaimInput(value))}
          placeholder="XXXX-XXXX"
          aria-label={t('connection_gate.claim_code_label')}
          invalid={error !== null}
          autoComplete="off"
          autoCapitalize="characters"
          autoFocus
        />
        {error && (
          <Callout tone="danger" announce="now">
            {mask(error)}
          </Callout>
        )}
        <Button type="submit" variant="primary" block disabled={!complete} busy={pending}>
          {t('connection_gate.claim_submit')}
        </Button>
      </form>
      <p className={styles.hint}>
        {t('connection_gate.claim_hint')}
        {LOG_COMMANDS.map((command) => (
          <Fragment key={command}>
            <br />
            <code>{command}</code>
          </Fragment>
        ))}
      </p>
    </Door>
  );
}
