import { type ReactElement, type ReactNode, type Ref, useContext, useEffect } from "react";
import { cx } from "../lib/cx";
import { useText } from "../provider/text";
import { type PageAction, PageHeader } from "./PageHeader";
import { PageStrip, type PageStripProps } from "./PageStrip";
import { AppShellContext } from "./shell";

export interface PageProps extends PageStripProps {
  /**
   * A `Headline`, on an overview. It is the page's main heading, so the title is then only in the
   * strip.
   */
  headline?: ReactNode | undefined;
  /** Replaces the title's text in the page, for a title made of more than its name. */
  heading?: ReactNode | undefined;
  /** Before the title, level with its first line. */
  icon?: ReactNode | undefined;
  /** The title, so focus can move to it after the thing it was on has gone. */
  titleRef?: Ref<HTMLHeadingElement> | undefined;
  count?: number | string | undefined;
  status?: ReactNode | undefined;
  meta?: ReactNode | undefined;
  actions?: readonly PageAction[] | undefined;
  /** At the end of the title's line, such as a search field. */
  headerEnd?: ReactNode | undefined;
  /** Under the title and above the tabs, so it stays on each of them: a `Callout` about the thing itself. */
  notice?: ReactNode | undefined;
  /** Under the title and above everything else: `Tabs`. */
  tabs?: ReactNode | undefined;
  /** A `RightRail`. In narrow windows it sits right under the headline or title. */
  rail?: ReactNode | undefined;
  /**
   * "normal" is up to 1400px. "wide" has no limit. "bleed" also drops the space around the content,
   * for something that fills the window. Defaults to "normal".
   */
  width?: "normal" | "wide" | "bleed" | undefined;
  /** Hides the bottom bar on phones, for a page that needs the whole screen. */
  hidePhoneBar?: boolean | undefined;
  /** The whole window title. Defaults to the page's title and the app's name. */
  documentTitle?: string | undefined;
  className?: string | undefined;
  children?: ReactNode | undefined;
}

/** One page inside the `AppShell`: the strip, one main heading, the content and the rail. */
export function Page({
  headline,
  heading,
  icon,
  titleRef,
  count,
  status,
  meta,
  actions,
  headerEnd,
  notice,
  tabs,
  rail,
  width = "normal",
  hidePhoneBar = false,
  documentTitle,
  className,
  children,
  ...strip
}: PageProps): ReactElement {
  const shell = useContext(AppShellContext);
  const text = useText();
  const setBarHidden = shell?.setBarHidden;
  const appName = shell?.appName;
  const title = documentTitle ?? (appName ? `${strip.title} · ${appName}` : strip.title);
  const windowTitle = text(title);

  useEffect(() => {
    document.title = windowTitle;
  }, [windowTitle]);

  useEffect(() => {
    if (!hidePhoneBar || !setBarHidden) return;
    setBarHidden(true);
    return () => setBarHidden(false);
  }, [hidePhoneBar, setBarHidden]);

  return (
    <div className={cx("pg-page", className)}>
      <PageStrip {...strip} />
      <div
        className="pg-page-body"
        data-rail={Boolean(rail) || undefined}
        data-tabs={Boolean(tabs) || undefined}
        data-width={width}
      >
        <div className="pg-page-lead">
          {headline ?? (
            <PageHeader
              ref={titleRef}
              title={heading ?? strip.title}
              icon={icon}
              count={count}
              status={status}
              meta={meta}
              actions={actions}
              end={headerEnd}
            />
          )}
          {notice}
        </div>
        {tabs ? <div className="pg-page-tabs">{tabs}</div> : null}
        {rail ? <div className="pg-page-rail">{rail}</div> : null}
        <div className="pg-page-content">{children}</div>
      </div>
    </div>
  );
}
