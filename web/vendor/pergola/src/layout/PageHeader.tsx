import type { ReactElement, ReactNode, Ref } from "react";
import { LaterMenu, useMenuAhead } from "#late/menu";
import { Button, type ButtonVariant } from "../controls/Button";
import { LinkButton } from "../controls/LinkButton";
import type { ActionItem } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface PageAction extends ActionItem {
  /** The page's one main button. It stays on phones, and the rest move into a menu. */
  primary?: boolean | undefined;
  /** Stays beside the main button on phones too. At most two. */
  keep?: boolean | undefined;
}

export interface PageHeaderProps {
  /** Focus can move to the title, such as after the thing it was on has gone. */
  ref?: Ref<HTMLHeadingElement> | undefined;
  title: ReactNode;
  icon?: ReactNode | undefined;
  /** How many there are, muted after the title. */
  count?: number | string | undefined;
  /** One `StatusLabel` after the title. */
  status?: ReactNode | undefined;
  /** One line of facts. A `MetaRow`, or text. */
  meta?: ReactNode | undefined;
  actions?: readonly PageAction[] | undefined;
  /** Something other than buttons at the end, such as a countdown or a search field. */
  end?: ReactNode | undefined;
  /** Defaults to 1. */
  headingLevel?: 1 | 2 | undefined;
}

const MAX_BUTTONS = 3;
const MAX_KEPT = 2;

/** Which actions are buttons, on a desktop and on a phone. Every other one is in a menu. */
export function placeActions(actions: readonly PageAction[]): {
  desktop: ReadonlySet<PageAction>;
  phone: ReadonlySet<PageAction>;
} {
  if (actions.length === 1) {
    const only = new Set(actions);
    return { desktop: only, phone: only };
  }
  const primary = actions.filter((action) => action.primary && !action.danger).slice(0, 1);
  const rest = actions.filter((action) => !action.danger && !primary.includes(action));
  const kept = rest.filter((action) => action.keep).slice(0, MAX_KEPT);
  const others = rest.filter((action) => !kept.includes(action));
  return {
    desktop: new Set(
      actions.length <= MAX_BUTTONS
        ? actions
        : [...primary, ...kept, ...others].slice(0, MAX_BUTTONS),
    ),
    phone: new Set([...primary, ...kept]),
  };
}

function ActionButton({ action }: { action: PageAction }): ReactElement {
  const { label, icon, href, busy, disabledReason } = action;
  let variant: ButtonVariant = "secondary";
  if (action.primary) variant = action.danger ? "danger" : "primary";
  else if (action.danger) variant = "danger-quiet";
  if (href !== undefined && !busy) {
    return (
      <LinkButton
        variant={variant}
        icon={icon}
        href={href}
        external={action.external}
        {...(action.download === undefined ? {} : { download: action.download })}
        disabledReason={disabledReason}
      >
        {label}
      </LinkButton>
    );
  }
  return (
    <Button
      variant={variant}
      icon={icon}
      busy={busy}
      disabledReason={disabledReason}
      onClick={() => action.onSelect?.()}
    >
      {label}
    </Button>
  );
}

/**
 * The page's title, one line of facts and its actions. `Page` draws it, so an app needs it only for
 * a page of its own shape.
 */
export function PageHeader({
  ref,
  title,
  icon,
  count,
  status,
  meta,
  actions = [],
  end,
  headingLevel = 1,
}: PageHeaderProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  useMenuAhead();
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const { desktop, phone } = placeActions(actions);
  const last = (a: PageAction, b: PageAction) =>
    Number(a.danger ?? false) - Number(b.danger ?? false);
  const menu = (shown: ReadonlySet<PageAction>, on: "desktop" | "phone") => {
    const items = actions.filter((action) => !shown.has(action)).sort(last);
    if (items.length === 0) return null;
    return (
      <span className="pg-page-header-action" data-on={on}>
        <LaterMenu items={items} label={labels.moreActions} />
      </span>
    );
  };

  return (
    <div
      className="pg-page-header"
      data-phone-menu={(actions.length > 0 && phone.size === 0) || undefined}
    >
      <div className="pg-page-header-main">
        {icon ? <span className="pg-page-header-icon">{icon}</span> : null}
        <div className="pg-page-header-text">
          <div className="pg-page-header-line">
            <Heading className="pg-page-header-title" tabIndex={-1} ref={ref}>
              {text(title)}
            </Heading>
            {/* A space leaves no gap where the line breaks, and a margin would. */}
            {count === undefined ? null : (
              <>
                {" "}
                <span className="pg-page-header-count">{text(count)}</span>
              </>
            )}
            {status ? (
              <>
                {" "}
                <span className="pg-page-header-status">{status}</span>
              </>
            ) : null}
          </div>
          {meta ? <div className="pg-page-header-meta">{text(meta)}</div> : null}
        </div>
      </div>
      {actions.length > 0 ? (
        <div className="pg-page-header-actions">
          {actions.map((action) => {
            const [wide, narrow] = [desktop.has(action), phone.has(action)];
            if (!wide && !narrow) return null;
            const on = wide && narrow ? undefined : wide ? "desktop" : "phone";
            return (
              <span className="pg-page-header-action" data-on={on} key={action.id}>
                <ActionButton action={action} />
              </span>
            );
          })}
          {menu(desktop, "desktop")}
          {menu(phone, "phone")}
        </div>
      ) : null}
      {end ? <div className="pg-page-header-end">{end}</div> : null}
    </div>
  );
}
