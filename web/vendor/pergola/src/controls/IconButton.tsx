import type { DOMAttributes, ReactElement, ReactNode, Ref } from "react";
import { Spinner } from "../content/Spinner";
import { cx } from "../lib/cx";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { Button, type ButtonProps } from "./Button";
import { useKeptFocus } from "./refs";

export interface IconButtonProps
  extends Omit<
    ButtonProps,
    "ref" | "variant" | "icon" | "iconEnd" | "block" | "busyLabel" | "disabledReason" | "children"
  > {
  /** A button, or an anchor with `href` while it is neither busy nor disabled. */
  ref?: Ref<HTMLAnchorElement | HTMLButtonElement> | undefined;
  /** What it does. The accessible name, and the tooltip unless there is a `title`. */
  label: string;
  /** 16px for "md" and 14px for "sm" look right. */
  icon: ReactNode;
  /** "ghost" has no border until the pointer is over it. Defaults to "ghost". */
  variant?: "secondary" | "ghost" | "primary" | "danger-quiet" | undefined;
  /**
   * Spins the icon it already has while it is `busy`, instead of replacing it. For Refresh. With `aria-busy` in
   * the place of `busy` it spins too, and still takes a press.
   */
  spin?: boolean | undefined;
  /** A small mark on its corner, usually a `NavBadge`. Add its meaning to `label`. */
  badge?: ReactNode | undefined;
  /** Makes it a link that looks the same, and a button while it cannot be followed. */
  href?: string | undefined;
  /** With `href`: opens in a new tab. */
  external?: boolean | undefined;
  /** With `href`: downloads the file. */
  download?: boolean | string | undefined;
}

type Drawn = HTMLAnchorElement | HTMLButtonElement;

/** The type of a method, which also takes a handler that says itself that its element is a button. */
type HandlerOf<Event> = { handle(event: Event): void }["handle"];

/**
 * With an address, a handler gets the anchor, or the button while that cannot be followed. Ask which before
 * using what only a button has: `event.currentTarget instanceof HTMLButtonElement`.
 */
export type IconLinkProps = {
  [Name in keyof IconButtonProps]: Name extends keyof DOMAttributes<Drawn>
    ? DOMAttributes<Drawn>[Name] extends ((event: infer Event) => void) | undefined
      ? HandlerOf<Event> | undefined
      : IconButtonProps[Name]
    : IconButtonProps[Name];
};

/** A square button with only an icon. It is drawn at 28 or 32px and answers to a 44px touch. */
export function IconButton(props: IconButtonProps & { href?: undefined }): ReactElement;
export function IconButton(props: IconLinkProps): ReactElement;
export function IconButton({
  ref,
  label,
  icon,
  variant = "ghost",
  size = "md",
  spin = false,
  busy = false,
  disabled = false,
  badge,
  href,
  external,
  download,
  className,
  title,
  "aria-busy": ariaBusy,
  ...rest
}: IconLinkProps): ReactElement {
  const text = useText();
  const name = text(label);
  const kept = useKeptFocus(ref);
  const classes = cx("pg-icon-button", className);
  const isWorking = busy || ariaBusy === true || ariaBusy === "true";
  const content = (
    <>
      <span className="pg-icon-button-icon" data-spin={(spin && isWorking) || undefined}>
        {busy && !spin ? <Spinner size={14} /> : icon}
      </span>
      {badge ? <span className="pg-icon-button-badge">{badge}</span> : null}
    </>
  );
  if (href !== undefined && !disabled && !busy) {
    // What only a button has.
    const {
      type,
      form,
      formAction,
      formEncType,
      formMethod,
      formNoValidate,
      formTarget,
      name: _name,
      value,
      pressed,
      ...shared
    } = rest;
    return (
      <Link
        {...shared}
        ref={kept}
        href={href}
        external={external}
        {...(download === undefined ? {} : { download })}
        className={cx("pg-button", classes)}
        data-variant={variant}
        data-size={size}
        aria-label={name}
        aria-busy={ariaBusy}
        title={text(title) ?? name}
      >
        {content}
      </Link>
    );
  }
  return (
    <Button
      {...rest}
      ref={kept}
      variant={variant}
      size={size}
      disabled={disabled || busy}
      className={classes}
      aria-label={name}
      aria-busy={isWorking || undefined}
      title={text(title) ?? name}
    >
      {content}
    </Button>
  );
}
