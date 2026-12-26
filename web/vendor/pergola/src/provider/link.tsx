import { type ReactElement, useContext } from "react";
import { PergolaContext } from "./context";
import { type LinkProps, PlainLink } from "./plainLink";

export interface AdaptedLinkProps extends LinkProps {
  /** Opens in a new tab, without passing the page's address. */
  external?: boolean | undefined;
}

/**
 * Every link in the library goes through here. Addresses inside the app use the app's link
 * component. Downloads, new tabs and other sites are plain anchors, which a router must not catch.
 */
export function Link({ external, ...props }: AdaptedLinkProps): ReactElement {
  const { link: AppLink } = useContext(PergolaContext);
  // A plain anchor is called, not drawn as a part of its own: a table has one in every row.
  if (external) {
    return PlainLink({ target: "_blank", rel: "noopener noreferrer", ...props });
  }
  const leaves = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(props.href);
  if (leaves || props.download !== undefined || props.target !== undefined) {
    return PlainLink(props);
  }
  return AppLink === PlainLink ? PlainLink(props) : <AppLink {...props} />;
}
