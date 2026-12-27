import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, CodeText, KeyValue, KeyValueRow, LinkButton, StatusLabel } from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { UsageEvent } from '@/services/api/taproot';
import { requestLogHref } from '../logic/links';
import { providerName } from '../logic/accounts';
import { deviceFilterKey, loginLabel } from '../logic/devices';
import { DASH, formatFullDateTime, formatMs, formatUSDPrecise } from '../logic/format';

interface Props {
  /** Kept after close so the dialog's exit animation still shows the record. */
  event: UsageEvent | null;
  open: boolean;
  onClose: () => void;
  accountLabel: (authIndex: string) => string;
  deviceLabel: (deviceKey: string, fallbackName?: string) => string;
  showEmails: boolean;
  onFilterSession: (sessionId: string) => void;
}

export function RequestDrawer({
  event,
  open,
  onClose,
  accountLabel,
  deviceLabel,
  showEmails,
  onFilterSession,
}: Props) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const n = (value: number) => value.toLocaleString();

  const rows: [string, ReactNode][] = event
    ? [
        [t('taproot_usage.detail.time'), formatFullDateTime(event.t)],
        [
          t('taproot_usage.detail.status'),
          event.failed ? (
            <StatusLabel tone="danger">
              {t('taproot_usage.requests.failed_badge')} {event.statusCode || ''}
            </StatusLabel>
          ) : (
            event.statusCode || DASH
          ),
        ],
        [t('taproot_usage.detail.account'), accountLabel(event.authIndex)],
        [
          t('taproot_usage.detail.device'),
          deviceLabel(deviceFilterKey(event.deviceId ?? ''), event.deviceName),
        ],
        [
          t('taproot_usage.detail.device_login'),
          loginLabel(event.deviceLogin ?? '', showEmails) || DASH,
        ],
        [t('taproot_usage.detail.provider'), providerName(event.provider) || DASH],
        [t('taproot_usage.detail.model'), event.model || DASH],
        [t('taproot_usage.detail.alias'), event.alias || DASH],
        [
          t('taproot_usage.detail.stream'),
          event.stream ? t('taproot_usage.detail.yes') : t('taproot_usage.detail.no'),
        ],
        [t('taproot_usage.detail.service_tier'), event.serviceTier || DASH],
        [t('taproot_usage.detail.latency'), formatMs(event.latencyMs)],
        [t('taproot_usage.detail.ttft'), formatMs(event.ttftMs)],
        [t('taproot_usage.detail.input'), n(event.inputTokens)],
        [t('taproot_usage.detail.output'), n(event.outputTokens)],
        [t('taproot_usage.detail.reasoning'), n(event.reasoningTokens)],
        [t('taproot_usage.detail.cache_read'), n(event.cacheReadTokens)],
        [t('taproot_usage.detail.cache_write'), n(event.cacheWriteTokens)],
        [
          t('taproot_usage.detail.cache_write_split'),
          `${n(event.cacheWrite5mTokens)} / ${n(event.cacheWrite1hTokens)}`,
        ],
        [
          t('taproot_usage.detail.cost'),
          event.priced ? formatUSDPrecise(event.costUSD) : t('taproot_usage.detail.unpriced'),
        ],
        [t('taproot_usage.detail.session'), <CodeText>{mask(event.sessionId) || DASH}</CodeText>],
        [
          t('taproot_usage.detail.parent_session'),
          <CodeText>{mask(event.parentSessionId ?? '') || DASH}</CodeText>,
        ],
        [t('taproot_usage.detail.trace'), <CodeText>{event.traceId || DASH}</CodeText>],
        [t('taproot_usage.detail.source'), event.source || DASH],
      ]
    : [];

  const log = event?.requestId ? requestLogHref(event.requestId) : null;
  return (
    <Dialog
      open={open && event !== null}
      onClose={onClose}
      closeOnOutside
      title={event?.requestId ?? ''}
      description={t('taproot_usage.detail.eyebrow')}
      footer={
        <>
          {event?.sessionId ? (
            <Button onClick={() => onFilterSession(event.sessionId)}>
              {t('taproot_usage.detail.session_requests')}
            </Button>
          ) : null}
          {log ? (
            <LinkButton variant="primary" href={`${log.pathname}${log.search}`}>
              {t('taproot_usage.detail.open_log')}
            </LinkButton>
          ) : null}
        </>
      }
    >
      <KeyValue divided label={t('taproot_usage.detail.eyebrow')}>
        {rows.map(([label, value]) => (
          <KeyValueRow key={label} label={label}>
            {value}
          </KeyValueRow>
        ))}
      </KeyValue>
    </Dialog>
  );
}
