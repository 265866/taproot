import type { AnchorHTMLAttributes, ComponentType, ReactElement, Ref } from "react";

/** What the library passes to the app's link component. */
export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  href: string;
  /** Where the page should end up. "keep" stays put, for tabs and sorting. Defaults to "top". */
  scroll?: "top" | "keep" | undefined;
  ref?: Ref<HTMLAnchorElement> | undefined;
}

/**
 * The app's router link. It must render one `<a>` with every attribute it is given, and leave
 * clicks with a modifier key to the browser.
 */
export type LinkComponent = ComponentType<LinkProps>;

/** The default: a plain anchor. */
export function PlainLink({ scroll: _scroll, ...rest }: LinkProps): ReactElement {
  return <a {...rest} />;
}
