import type { ReactElement, ReactNode, Ref } from "react";
import { cx } from "../lib/cx";
import { IconArrowRight, IconExternalLink } from "../lib/icons";
import type { ControlSize } from "../lib/types";
import { useLabels } from "../provider/context";
import { type AdaptedLinkProps, Link } from "../provider/link";
import { useText } from "../provider/text";
import { Button, type ButtonVariant } from "./Button";
import { useKeptFocus } from "./refs";

export interface LinkButtonProps extends Omit<AdaptedLinkProps, "children" | "ref"> {
  /** An anchor, or a button while it is disabled. */
  ref?: Ref<HTMLAnchorElement | HTMLButtonElement> | undefined;
  /** The same looks as `Button`. "link" is underlined text. Defaults to "secondary". */
  variant?: ButtonVariant | undefined;
  size?: ControlSize | undefined;
  icon?: ReactNode | undefined;
  /** Adds an arrow after the label, for a link to more of the same. */
  arrow?: boolean | undefined;
  block?: boolean | undefined;
  /** Cannot be followed now. It becomes a disabled button in the same place. */
  disabled?: boolean | undefined;
  /** The same, with the reason written under it. */
  disabledReason?: string | undefined;
  children?: ReactNode | undefined;
}

/** A real link that looks like a button, so it opens in a new tab like any other. */
export function LinkButton({
  ref,
  variant = "secondary",
  size = "md",
  icon,
  arrow = false,
  block = false,
  disabled = false,
  disabledReason,
  external,
  className,
  children,
  ...rest
}: LinkButtonProps): ReactElement {
  const text = useText();
  const labels = useLabels();
  const kept = useKeptFocus(ref);
  const end = external ? (
    <IconExternalLink size={13} />
  ) : arrow ? (
    <IconArrowRight size={13} />
  ) : null;
  if (disabled || disabledReason !== undefined) {
    return (
      <Button
        ref={kept}
        variant={variant}
        size={size}
        icon={icon}
        iconEnd={end}
        block={block}
        disabled
        disabledReason={disabledReason}
        className={className}
      >
        {children}
      </Button>
    );
  }
  return (
    <Link
      {...rest}
      ref={kept}
      external={external}
      className={cx("pg-button", className)}
      data-variant={variant}
      data-size={size}
      data-block={block || undefined}
    >
      {icon}
      <span className="pg-button-label">{text(children)}</span>
      {external ? <span className="pg-sr-only">{labels.newTab}</span> : null}
      {end}
    </Link>
  );
}
