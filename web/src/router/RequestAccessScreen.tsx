import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, FormField, TextField } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import { submitAccessRequest } from './accessRequest';
import { Door } from './Door';
import styles from './Door.module.scss';

interface RequestAccessScreenProps {
  /** The device already has an open request, so the screen starts in its sent state. */
  requested: boolean;
  /** The device can already use the proxy, so it asks for the dashboard. */
  proxy: boolean;
  /** The name to start the form with. */
  defaultName: string;
  request: (name: string) => Promise<unknown>;
  /** Connects again, which opens the dashboard once the request was allowed. */
  onCheck: () => void;
}

/**
 * The connection gate for a tailnet device without Admin on a claimed server: it asks the
 * server's admin for access, or for the dashboard when it has Proxy, and may name itself. The
 * request grants nothing.
 */
export function RequestAccessScreen({
  requested,
  proxy,
  defaultName,
  request,
  onCheck,
}: RequestAccessScreenProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [sent, setSent] = useState(requested);
  const [name, setName] = useState(defaultName);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    const outcome = await submitAccessRequest(name, request, t);
    setPending(false);
    if (outcome.kind === 'sent') setSent(true);
    else if (outcome.kind === 'has_access') onCheck();
    else setError(outcome.message);
  };

  if (sent) {
    return (
      <Door key="sent" role="status" title={t('connection_gate.request_sent')}>
        <Button variant="primary" block onClick={onCheck}>
          {t('connection_gate.request_check')}
        </Button>
        <Button variant="ghost" block onClick={() => setSent(false)}>
          {t('connection_gate.request_rename')}
        </Button>
      </Door>
    );
  }

  return (
    <Door
      key="form"
      title={t(proxy ? 'connection_gate.request_dashboard_title' : 'connection_gate.request_title')}
    >
      <form className={styles.body} onSubmit={(event) => void submit(event)}>
        <FormField label={t('connection_gate.request_name_label')}>
          <TextField
            value={name}
            onValueChange={setName}
            autoComplete="off"
            maxLength={64}
            invalid={error !== null}
          />
        </FormField>
        {error && (
          <Callout tone="danger" announce="now">
            {mask(error)}
          </Callout>
        )}
        <Button type="submit" variant="primary" block busy={pending}>
          {t(proxy ? 'connection_gate.request_dashboard_submit' : 'connection_gate.request_submit')}
        </Button>
      </form>
    </Door>
  );
}
