import { useEffect, useId, useLayoutEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  IconButton,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  SegmentedControl,
} from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import type { ChartView } from '@/features/taproot-quota/model/chart';
import {
  BURN_WINDOWS_HOURS,
  FUTURE_USAGE,
  type BurnWindowHours,
  type FutureUsage,
} from '@/features/taproot-quota/model/poolView';
import {
  defaultRange,
  isDefaultRange,
  shiftRange,
  type DateRange,
} from '@/features/taproot-quota/model/range';
import { usePopover } from '@/hooks/usePopover';
import { rangeText, viewSummary, type ViewChoices } from '../viewSummary';
import { RadioList } from './RadioList';
import { ProviderFilter, type ProviderChoices } from './ProviderFilter';
import styles from './ViewControls.module.scss';

interface ViewControlsProps extends ViewChoices {
  /** Below `$breakpoint-mobile`: a View button and its sheet instead of the one-row controls. */
  phone: boolean;
  /** On a phone, Remaining / Drain rate fits beside View (375 px and up); narrower, it moves in. */
  metricBeside: boolean;
  onViewChange: (view: ChartView) => void;
  onBurnHoursChange: (hours: BurnWindowHours) => void;
  onFutureChange: (future: FutureUsage) => void;
  onRangeChange: (range: DateRange) => void;
  /** The clock "Today" returns to, and which marks the default range. */
  clock: number;
  locale?: string;
  /** The provider filter, drawn in the desktop row; the page draws it above a phone's. */
  providers: ProviderChoices | null;
  onProviderChange: (type: string) => void;
}

/** What the Projection panel leaves free beside the window's edge. */
const PANEL_EDGE = 16;

const FUTURES = Object.keys(FUTURE_USAGE) as FutureUsage[];

/**
 * The Accounts chart's controls. Desktop: one row of the provider, the metric, a Projection menu
 * (burn window and future usage), and the dates. Phone: the metric beside a View button whose
 * dialog holds the rest.
 */
export function ViewControls(props: ViewControlsProps) {
  const { t } = useTranslation();
  const { phone, view, burnHours, future, range, clock, locale } = props;
  const [viewOpen, setViewOpen] = useState(false);
  // Turning a phone to a wider layout drops the dialog; turning back must not reopen it.
  if (!phone && viewOpen) setViewOpen(false);
  const futureLabelId = useId();

  const metricOptions = [
    { value: 'remaining' as const, label: t('taproot_quota.controls.remaining') },
    { value: 'drain' as const, label: t('taproot_quota.controls.drain') },
  ];
  const burnOptions = BURN_WINDOWS_HOURS.map((h) => ({
    value: `${h}` as `${BurnWindowHours}`,
    label: t('taproot_quota.controls.hours', { count: h }),
  }));
  const futureOptions = FUTURES.map((value) => ({
    value,
    label: t(`taproot_quota.controls.future_${value}`),
  }));
  const setBurn = (value: `${BurnWindowHours}`) =>
    props.onBurnHoursChange(Number(value) as BurnWindowHours);
  const atToday = isDefaultRange(range, clock);

  const size = phone ? 'md' : 'sm';
  const dateControls = (inDialog: boolean): ReactNode => (
    <>
      <IconButton
        variant="secondary"
        size={size}
        label={t('taproot_quota.controls.previous')}
        icon={<IconChevronLeft size={16} />}
        onClick={() => props.onRangeChange(shiftRange(range, -1))}
      />
      {inDialog ? (
        <span className={styles.pagerLabel} aria-live="polite">
          {rangeText(range, locale, t)}
        </span>
      ) : null}
      <IconButton
        variant="secondary"
        size={size}
        label={t('taproot_quota.controls.next')}
        icon={<IconChevronRight size={16} />}
        onClick={() => props.onRangeChange(shiftRange(range, 1))}
      />
      <Button
        size={size}
        disabled={atToday}
        onClick={() => props.onRangeChange(defaultRange(clock))}
      >
        {t('taproot_quota.controls.today')}
      </Button>
    </>
  );

  const metric = (label: string) => (
    <SegmentedControl<ChartView>
      label={label}
      value={view}
      onChange={props.onViewChange}
      options={metricOptions}
    />
  );
  const burn = (
    <SegmentedControl
      label={t('taproot_quota.controls.burn_over')}
      block
      value={`${burnHours}` as `${BurnWindowHours}`}
      onChange={setBurn}
      options={burnOptions}
    />
  );

  if (!phone) {
    const { providers } = props;
    return (
      <div className={styles.row}>
        {providers ? <ProviderFilter {...providers} onChange={props.onProviderChange} /> : null}
        {metric(t('taproot_quota.controls.view'))}
        <ProjectionButton
          value={`${t('taproot_quota.controls.burn_short', { hours: burnHours })} · ${t(
            `taproot_quota.controls.pace_${future}`
          )}`}
        >
          <Group label={t('taproot_quota.controls.burn_over')}>{burn}</Group>
          <Group label={t('taproot_quota.controls.future')} labelId={futureLabelId}>
            <RadioList
              variant="popover"
              labelledBy={futureLabelId}
              value={future}
              onChange={props.onFutureChange}
              options={futureOptions}
            />
          </Group>
        </ProjectionButton>
        <span className={styles.dates}>
          <span className={styles.rangeLabel} aria-live="polite">
            {rangeText(range, locale, t)}
          </span>
          {dateControls(false)}
        </span>
      </div>
    );
  }

  const { metricBeside } = props;
  const summary = viewSummary(
    { view, burnHours, future, range },
    { includeMetric: !metricBeside, clock, locale },
    t
  );
  const close = () => setViewOpen(false);
  return (
    <>
      <div className={styles.phoneRow}>
        {metricBeside ? (
          <div className={styles.metric}>{metric(t('taproot_quota.controls.view'))}</div>
        ) : null}
        <Button
          className={styles.viewButton}
          iconEnd={<IconChevronDown size={14} />}
          aria-label={t('taproot_quota.controls.view_button', { summary: summary.join(', ') })}
          aria-haspopup="dialog"
          aria-expanded={viewOpen}
          onClick={() => setViewOpen(true)}
        >
          <span className={styles.viewSummary}>
            <b>{summary[0]}</b>
            {summary.slice(1).map((part) => ` · ${part}`)}
          </span>
        </Button>
      </div>
      <Dialog
        open={viewOpen}
        onClose={close}
        title={t('taproot_quota.controls.view_title')}
        size="sm"
        closeOnOutside
        footer={
          <Button variant="primary" onClick={close}>
            {t('common.done')}
          </Button>
        }
      >
        <div className={styles.groups}>
          {metricBeside ? null : (
            <Group label={t('taproot_quota.controls.chart_shows')}>
              {metric(t('taproot_quota.controls.chart_shows'))}
            </Group>
          )}
          <Group
            label={t('taproot_quota.controls.burn_over')}
            note={t('taproot_quota.controls.burn_note')}
          >
            {burn}
          </Group>
          <Group label={t('taproot_quota.controls.future')} labelId={futureLabelId}>
            <RadioList
              labelledBy={futureLabelId}
              value={future}
              onChange={props.onFutureChange}
              options={futureOptions}
            />
          </Group>
          <Group label={t('taproot_quota.controls.dates')}>
            <div className={styles.pager}>{dateControls(true)}</div>
          </Group>
        </div>
      </Dialog>
    </>
  );
}

/** A named set of choices in the Projection panel or the View dialog. */
function Group({
  label,
  labelId,
  note,
  children,
}: {
  label: string;
  labelId?: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <span id={labelId}>{label}</span>
        {note ? <span className={styles.groupNote}>{note}</span> : null}
      </div>
      {children}
    </div>
  );
}

/**
 * Projection and its panel. The panel stays open while its choices change, so the chart can be
 * watched meanwhile; Pergola's menu closes at each choice. Focus starts on the first chosen option.
 */
function ProjectionButton({ value, children }: { value: string; children: ReactNode }) {
  const { t } = useTranslation();
  const panelId = useId();
  const { open, setOpen, rootRef, triggerRef, panelRef } = usePopover({});
  useEffect(() => {
    if (!open) return;
    panelRef.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.focus({ preventScroll: true });
  }, [open, panelRef]);
  // It starts under its button and moves left as far as the window needs.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const panel = panelRef.current;
      if (!panel) return;
      panel.style.left = '0px';
      const { right } = panel.getBoundingClientRect();
      const over = right + PANEL_EDGE - document.documentElement.clientWidth;
      if (over > 0) panel.style.left = `${-over}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, panelRef]);

  return (
    <div className={styles.projection} ref={rootRef}>
      <Button
        ref={triggerRef}
        iconEnd={<IconChevronDown size={14} />}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        <span className={styles.projectionLabel}>{t('taproot_quota.controls.projection')}</span>{' '}
        {value}
      </Button>
      {open ? (
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label={t('taproot_quota.controls.projection')}
          className={styles.panel}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
