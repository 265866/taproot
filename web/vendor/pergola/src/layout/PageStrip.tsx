import {
  memo,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { IconButton } from "../controls/IconButton";
import { toTime } from "../hooks/format";
import { UpdatedAgo } from "../hooks/UpdatedAgo";
import { IconArrowLeft, IconMenu, IconRefresh } from "../lib/icons";
import type { Moment } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { type Crumb, CrumbTrail } from "./Breadcrumbs";
import { NavBadge } from "./NavBadge";
import { AppShellContext } from "./shell";

export interface PageStripProps {
  /** The page's name. It stands at the start on phones, and where there are no crumbs. */
  title: string;
  /** The pages above this one. The page itself is added at the end. */
  crumbs?: readonly Crumb[] | undefined;
  /** Shows a Back link on phones, for a page inside another. */
  back?: { href: string; label?: string | undefined } | undefined;
  /** When the data was read. Leave it out for a page that has nothing to refresh. */
  updatedAt?: Moment | null | undefined;
  /** Why the last refresh failed. */
  refreshError?: string | null | undefined;
  /** How often it refreshes by itself, such as "every 15 s". */
  interval?: string | undefined;
  /** A refresh is running, whoever started it. */
  refreshing?: boolean | undefined;
  /** Shows the Refresh button. A promise it returns keeps it busy, and a rejection is announced. */
  onRefresh?: (() => unknown) | undefined;
  /** Before the time: a switch, or the app's connection state. */
  stripEnd?: ReactNode | undefined;
}

/** The page's data changes far more often than what this says of it. */
const Stamp = memo(UpdatedAgo);

/** The thin bar that stays at the top of a page. `Page` draws it. */
export function PageStrip({
  title,
  crumbs,
  back,
  updatedAt,
  refreshError,
  interval,
  refreshing = false,
  onRefresh,
  stripEnd,
}: PageStripProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const shell = useContext(AppShellContext);
  const [pending, setPending] = useState(false);
  /**
   * Pressed during a read, which may have begun before what the reader wants to see. By the time the read ends the page
   * may be about something else, or somebody else, and then nobody asks any more.
   */
  const [asked, setAsked] = useState<Pick<PageStripProps, "title" | "onRefresh"> | null>(null);
  /** The page, and when its data was read, as a refresh from here failed. Newer data ends the failure. */
  const [failed, setFailed] = useState<{ title: string; readAt: number | null } | null>(null);
  const readAt = toTime(updatedAt);
  const latest = useRef({ title, onRefresh, readAt });
  useEffect(() => {
    latest.current = { title, onRefresh, readAt };
  });
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reading = refreshing || pending;
  const busy = reading || asked !== null;
  const broken = (failed?.title === title && failed.readAt === readAt) || Boolean(refreshError);
  const read = async () => {
    setAsked(null);
    setPending(true);
    setFailed(null);
    try {
      await onRefresh?.();
    } catch {
      const { current: now } = latest;
      if (mounted.current && now.onRefresh && now.title === title) setFailed(now);
    }
    if (mounted.current) setPending(false);
  };
  useEffect(() => {
    if (!asked) return;
    if (asked.title !== title || asked.onRefresh !== onRefresh) setAsked(null);
    else if (!reading) void read();
  });

  const { count = 0, tone, words } = shell?.attention ?? {};
  const menuLabel =
    count > 0 ? `${labels.openMenu}, ${words ?? labels.needAttention(count)}` : labels.openMenu;

  const isBare = !(
    crumbs?.length ||
    back ||
    shell?.phoneStatus ||
    stripEnd ||
    updatedAt !== undefined ||
    onRefresh
  );

  return (
    <div className="pg-strip" data-bare={isBare || undefined}>
      {back ? (
        <span className="pg-strip-back">
          <IconButton
            href={back.href}
            icon={<IconArrowLeft size={18} />}
            label={back.label ?? labels.back}
          />
        </span>
      ) : null}
      {shell?.hasMenuButton && !back ? (
        <span className="pg-strip-menu">
          <IconButton
            icon={<IconMenu size={18} />}
            label={menuLabel}
            aria-haspopup="dialog"
            aria-expanded={shell.menuOpen}
            onClick={() => shell.setMenuOpen(true)}
            badge={
              count > 0 ? (
                <NavBadge value={{ kind: "count", count, label: menuLabel, tone }} />
              ) : undefined
            }
          />
        </span>
      ) : null}
      {crumbs && crumbs.length > 0 ? (
        <div className="pg-strip-crumbs">
          <CrumbTrail items={[...crumbs, { label: title }]} />
        </div>
      ) : null}
      <span className="pg-strip-title" data-with-crumbs={Boolean(crumbs?.length) || undefined}>
        {text(title)}
      </span>
      {shell?.phoneStatus ? (
        <span className="pg-strip-phone-status">{shell.phoneStatus}</span>
      ) : null}
      <span className="pg-strip-end">
        {stripEnd}
        {updatedAt === undefined ? null : (
          <>
            <span className="pg-strip-time">
              <Stamp
                at={updatedAt}
                loading={busy}
                failed={broken}
                error={refreshError ?? undefined}
                interval={interval}
              />
            </span>
            <span className="pg-strip-time-short">
              <Stamp
                at={updatedAt}
                loading={busy}
                failed={broken}
                error={refreshError ?? undefined}
                compact
              />
            </span>
          </>
        )}
        {onRefresh ? (
          <IconButton
            className="pg-strip-refresh"
            size="sm"
            variant="secondary"
            icon={<IconRefresh size={13} />}
            label={busy ? labels.refreshing : labels.refresh}
            aria-busy={busy}
            spin
            onClick={reading ? () => setAsked({ title, onRefresh }) : read}
          />
        ) : null}
      </span>
      <span className="pg-sr-only" role="status">
        {broken && !busy ? labels.refreshFailed : ""}
      </span>
    </div>
  );
}
