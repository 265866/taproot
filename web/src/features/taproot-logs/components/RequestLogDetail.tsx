import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  Card,
  CodeText,
  Collapsible,
  IconChevronLeft,
  IconCopy,
  IconDownload,
  KeyValue,
  KeyValueRow,
  LinkButton,
  StatusLabel,
} from 'pergola';
import { useNotificationStore } from '@/stores';
import { useEmailMask } from '@/hooks/useEmailMask';
import {
  TaprootApiError,
  taprootApi,
  type HeaderMap,
  type RequestLogDetail as Detail,
  type RequestLogUpstream,
} from '@/services/api/taproot';
import { copyToClipboard } from '@/utils/clipboard';
import { getErrorMessage } from '@/utils/helpers';
import { lazyOnce, type Blobs } from '../model/blobs';
import { STATUS_TONE, formatBytes, formatDurationMs, statusTone } from '../model/format';
import { parseUpstream } from '../model/upstream';
import { BlobsContext } from './blobsContext';
import { BodyViewer } from './BodyViewer';
import styles from './RequestLogDetail.module.scss';
import tableLink from '@/features/taproot-usage/tableLink.module.scss';

const NO_BLOBS: Blobs = {};

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string; notFound: boolean }
  | { status: 'ready'; detail: Detail };

export function RequestLogDetail({
  requestId,
  accountLabel,
  onBack,
  onShowSession,
}: {
  requestId: string;
  accountLabel: (authIndex: string) => string;
  onBack: () => void;
  onShowSession: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { mask } = useEmailMask();
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: 'loading' });
    taprootApi
      .requestLog(requestId, 'ref')
      .then((detail) => {
        if (!cancelled) setLoad({ status: 'ready', detail });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const notFound = error instanceof TaprootApiError && error.status === 404;
        setLoad({ status: 'error', message: getErrorMessage(error), notFound });
      });
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  const copyId = async () => {
    const ok = await copyToClipboard(requestId);
    showNotification(
      t(ok ? 'taproot_logs.detail.id_copied' : 'taproot_logs.body.copy_failed'),
      ok ? 'success' : 'error'
    );
  };

  return (
    <section className={styles.detail} aria-labelledby="request-log-detail-title">
      <div className={styles.actions}>
        <Button variant="ghost" size="sm" icon={<IconChevronLeft size={16} />} onClick={onBack}>
          {t('taproot_logs.detail.back')}
        </Button>
        <span className={styles.spacer} />
        <Button
          variant="ghost"
          size="sm"
          icon={<IconCopy size={14} />}
          onClick={() => void copyId()}
        >
          {t('taproot_logs.detail.copy_id')}
        </Button>
        <LinkButton
          size="sm"
          icon={<IconDownload size={14} />}
          href={taprootApi.requestLogRawUrl(requestId)}
          download
        >
          {t('taproot_logs.detail.download_raw')}
        </LinkButton>
      </div>

      {load.status === 'loading' && (
        <div className={styles.note} role="status">
          {t('taproot_logs.detail.loading')}
        </div>
      )}
      {load.status === 'error' && (
        <Callout tone="danger">
          {load.notFound
            ? t('taproot_logs.detail.not_found', { id: requestId })
            : mask(t('taproot_logs.detail.load_failed', { message: load.message }))}
        </Callout>
      )}
      {load.status === 'ready' && (
        <DetailBody
          detail={load.detail}
          accountLabel={accountLabel}
          onShowSession={onShowSession}
        />
      )}
    </section>
  );
}

function DetailBody({
  detail,
  accountLabel,
  onShowSession,
}: {
  detail: Detail;
  accountLabel: (authIndex: string) => string;
  onShowSession: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { meta, request, response, upstream } = detail;
  // Both upstream sections share one fetch, made when the first of them opens. Copying a body
  // that holds placeholders fetches the original, once per record.
  const load = useMemo(() => {
    const id = meta.requestId;
    return {
      upstream: lazyOnce(() => taprootApi.requestLogUpstream(id, 'ref')),
      fullUpstream: lazyOnce(() => taprootApi.requestLogUpstream(id, 'inline')),
      full: lazyOnce(() => taprootApi.requestLog(id, 'inline')),
    };
  }, [meta.requestId]);
  const fullUpstream = (part: UpstreamPart) => () =>
    load.fullUpstream().then((sections) => sections[part]);
  /** The last of each says that it is long and takes a line of its own. */
  const facts: [string, ReactNode, boolean?][] = [
    [t('taproot_logs.columns.time'), new Date(meta.timestamp).toLocaleString()],
    [t('taproot_logs.columns.duration'), formatDurationMs(meta.durationMs)],
    [t('taproot_logs.columns.model'), meta.model || '—'],
    [t('taproot_logs.columns.account'), meta.authIndex ? accountLabel(meta.authIndex) : '—'],
    [
      t('taproot_logs.columns.session'),
      meta.sessionId ? (
        <Button
          variant="link"
          className={tableLink.link}
          size="sm"
          onClick={() => onShowSession(meta.sessionId ?? '')}
          title={t('taproot_logs.detail.show_session')}
        >
          {mask(meta.sessionId)}
        </Button>
      ) : (
        '—'
      ),
      true,
    ],
    [t('taproot_logs.detail.request_id'), <CodeText key="id">{meta.requestId}</CodeText>, true],
    [
      t('taproot_logs.detail.trace_id'),
      meta.traceId ? <CodeText key="trace">{meta.traceId}</CodeText> : '—',
      true,
    ],
    [
      t('taproot_logs.detail.sizes'),
      t('taproot_logs.detail.sizes_value', {
        request: formatBytes(meta.requestBytes),
        response: formatBytes(meta.responseBytes),
        record: formatBytes(meta.recordBytes),
      }),
      true,
    ],
    [t('taproot_logs.detail.streaming'), meta.streaming ? t('common.yes') : t('common.no')],
  ];

  return (
    <BlobsContext.Provider value={detail.blobs ?? NO_BLOBS}>
      <header className={styles.header}>
        <StatusLabel tone={STATUS_TONE[statusTone(meta.status)]} look="pill" mono>
          {meta.status}
        </StatusLabel>
        <h2 id="request-log-detail-title" className={styles.title}>
          <span className={styles.method}>{meta.method}</span> {mask(meta.url || meta.path)}
        </h2>
      </header>
      {meta.errorOnly && <p className={styles.note}>{t('taproot_logs.detail.error_only')}</p>}
      {meta.dropped && (
        <Callout tone="warning">
          {t('taproot_logs.detail.dropped', { reason: meta.dropped })}
        </Callout>
      )}
      <Card as="div">
        <KeyValue layout="grid" label={t('taproot_logs.columns.request')}>
          {facts.map(([label, value, wide]) => (
            <KeyValueRow key={label} label={label} wide={wide}>
              {value}
            </KeyValueRow>
          ))}
        </KeyValue>
      </Card>

      <Section title={t('taproot_logs.detail.request')} defaultOpen>
        <Headers headers={request.headers} />
        <SubTitle>{t('taproot_logs.detail.body')}</SubTitle>
        <BodyViewer
          text={request.body}
          size={meta.requestBytes}
          full={() => load.full().then((full) => full.request.body)}
        />
      </Section>

      <Section
        title={t('taproot_logs.detail.response')}
        hint={String(response.status || meta.status)}
        defaultOpen
      >
        {response.errors && response.errors.length > 0 && (
          <>
            <SubTitle>{t('taproot_logs.detail.local_errors')}</SubTitle>
            <ul className={styles.errors}>
              {response.errors.map((error, index) => (
                <li key={index}>{mask(error)}</li>
              ))}
            </ul>
          </>
        )}
        <Headers headers={response.headers} />
        <SubTitle>{t('taproot_logs.detail.body')}</SubTitle>
        <BodyViewer
          text={response.body}
          size={meta.responseBytes}
          full={() => load.full().then((full) => full.response.body)}
        />
      </Section>

      {upstream.errors && upstream.errors.length > 0 && (
        <Section title={t('taproot_logs.detail.upstream_errors')} defaultOpen>
          <ul className={styles.errors}>
            {upstream.errors.map((error, index) => (
              <li key={index}>
                <StatusLabel tone={STATUS_TONE[statusTone(error.status)]} look="pill" mono>
                  {error.status}
                </StatusLabel>{' '}
                {mask(error.message)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {(upstream.request || upstream.requestBytes) && (
        <Section
          title={t('taproot_logs.detail.upstream_request')}
          hint={upstream.requestBytes ? formatBytes(upstream.requestBytes) : undefined}
        >
          {upstream.request ? (
            <UpstreamAttempts text={upstream.request} full={fullUpstream('request')} />
          ) : (
            <DeferredUpstream load={load.upstream} part="request" full={fullUpstream('request')} />
          )}
        </Section>
      )}
      {(upstream.response || upstream.responseBytes) && (
        <Section
          title={t('taproot_logs.detail.upstream_response')}
          hint={upstream.responseBytes ? formatBytes(upstream.responseBytes) : undefined}
        >
          {upstream.response ? (
            <UpstreamAttempts text={upstream.response} full={fullUpstream('response')} />
          ) : (
            <DeferredUpstream
              load={load.upstream}
              part="response"
              full={fullUpstream('response')}
            />
          )}
        </Section>
      )}
      {upstream.websocketTimeline && (
        <Section title={t('taproot_logs.detail.websocket_timeline')}>
          <BodyViewer
            text={upstream.websocketTimeline}
            full={() => load.full().then((full) => full.upstream.websocketTimeline ?? '')}
          />
        </Section>
      )}
      {upstream.apiWebsocketTimeline && (
        <Section title={t('taproot_logs.detail.api_websocket_timeline')}>
          <BodyViewer
            text={upstream.apiWebsocketTimeline}
            full={() => load.full().then((full) => full.upstream.apiWebsocketTimeline ?? '')}
          />
        </Section>
      )}
    </BlobsContext.Provider>
  );
}

type UpstreamPart = 'request' | 'response';

function Section({
  title,
  hint,
  defaultOpen = false,
  children,
}: {
  title: string;
  hint?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Card as="div" padding="none">
      {/* Closed sections render nothing, so a large body costs nothing until it is opened. */}
      <Collapsible
        defaultOpen={defaultOpen}
        summary={
          <>
            {title} {hint && <span className={styles.hint}>{hint}</span>}
          </>
        }
      >
        <div className={styles.section}>{children}</div>
      </Collapsible>
    </Card>
  );
}

function SubTitle({ children }: { children: ReactNode }) {
  return <h3 className={styles.subTitle}>{children}</h3>;
}

function Headers({ headers }: { headers: HeaderMap }) {
  const { t } = useTranslation();
  const rows = Object.entries(headers).sort(([a], [b]) => a.localeCompare(b));
  if (rows.length === 0)
    return <p className={styles.note}>{t('taproot_logs.detail.no_headers')}</p>;
  return <KeyValues rows={rows.map(([name, values]) => [name, values.join(', ')])} />;
}

function KeyValues({ rows }: { rows: [string, string][] }) {
  const { mask } = useEmailMask();
  return (
    <KeyValue>
      {rows.map(([name, value], index) => (
        <KeyValueRow key={`${name}-${index}`} label={mask(name)} mono>
          {mask(value)}
        </KeyValueRow>
      ))}
    </KeyValue>
  );
}

/** Fetches the upstream sections the detail left out, on first open. */
function DeferredUpstream({
  load,
  part,
  full,
}: {
  load: () => Promise<RequestLogUpstream>;
  part: UpstreamPart;
  full: () => Promise<string>;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [state, setState] = useState<RequestLogUpstream | { error: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    load()
      .then((upstream) => !cancelled && setState(upstream))
      .catch((error: unknown) => !cancelled && setState({ error: getErrorMessage(error) }));
    return () => {
      cancelled = true;
    };
  }, [load]);
  if (state === null) return <p className={styles.note}>{t('taproot_logs.detail.loading')}</p>;
  if ('error' in state) return <p className={styles.note}>{mask(state.error)}</p>;
  return (
    <BlobsContext.Provider value={state.blobs ?? NO_BLOBS}>
      <UpstreamAttempts text={state[part]} full={full} />
    </BlobsContext.Provider>
  );
}

/** Mounted only inside an open section, so the split runs when someone looks. */
function UpstreamAttempts({ text, full }: { text: string; full: () => Promise<string> }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const blocks = useMemo(() => parseUpstream(text), [text]);
  // The original splits into the same blocks: a placeholder holds no line break.
  const fullBody = (index: number) => () =>
    full().then((original) => {
      const block = parseUpstream(original)[index];
      if (!block) throw new Error('upstream section changed');
      return block.body;
    });
  return (
    <>
      {blocks.map((block, index) => (
        <div key={index} className={styles.attempt}>
          {block.title && <SubTitle>{mask(block.title)}</SubTitle>}
          {block.fields.length > 0 && <KeyValues rows={block.fields} />}
          {block.headers.length > 0 && (
            <>
              <SubTitle>{t('taproot_logs.detail.headers')}</SubTitle>
              <KeyValues rows={block.headers} />
            </>
          )}
          {block.body && (
            <>
              <SubTitle>{t('taproot_logs.detail.body')}</SubTitle>
              <BodyViewer text={block.body} full={fullBody(index)} />
            </>
          )}
        </div>
      ))}
    </>
  );
}
