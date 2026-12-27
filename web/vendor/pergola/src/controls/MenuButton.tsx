import {
  cloneElement,
  type HTMLAttributes,
  type ReactElement,
  type Ref,
  type RefObject,
  useId,
  useRef,
  useState,
} from "react";
import { IconChevronDown, IconEllipsis } from "../lib/icons";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import type { MenuProps } from "./Menu";
import { type Held, type OpenedBy, usePress } from "./press";
import { useBothRefs } from "./refs";

export interface MenuPopupProps extends Pick<MenuProps, "items" | "label"> {
  id: string;
  align: "start" | "end";
  by: OpenedBy;
  held: Held;
  opener: RefObject<HTMLElement | null>;
  setOpen: (open: boolean) => void;
}

/** Not a component of its own, which would be one more to draw each time. */
export type DrawMenu = (props: MenuPopupProps) => ReactElement;

/** The button of a menu, which knows nothing of what it opens. A menu that loads later has the same one. */
export function MenuButton({
  items,
  label,
  trigger = "icon",
  size = "md",
  align = "end",
  open: given,
  onOpenChange,
  defaultOpen = false,
  draw,
  isHere = true,
}: MenuProps & {
  draw: DrawMenu;
  /** False while `draw` draws something else than the menu, because that has not come yet. */
  isHere?: boolean | undefined;
}): ReactElement {
  const [own, setOwn] = useState(defaultOpen);
  const open = given ?? own;
  const [by, setBy] = useState<OpenedBy>("pointer");
  const opener = useRef<HTMLElement>(null);
  const id = useId();

  const setOpen = (next: boolean) => {
    setOwn(next);
    onOpenChange?.(next);
  };
  const { press, held } = usePress(open, (next, how) => {
    setBy(how);
    setOpen(next);
  });

  let button: ReactElement<TriggerProps>;
  if (trigger === "icon") {
    button = <IconButton label={label} size={size} icon={<IconEllipsis size={16} />} />;
  } else if (trigger === "button") {
    button = (
      <Button size={size} iconEnd={<IconChevronDown size={14} />}>
        {label}
      </Button>
    );
  } else button = trigger as ReactElement<TriggerProps>;
  const { onMouseDown, onClick, onKeyDown, ref } = button.props;
  const setOpener = useBothRefs<HTMLElement>(opener, ref);

  return (
    <>
      {cloneElement(button, {
        ref: setOpener,
        "aria-haspopup": "menu",
        "aria-expanded": open && isHere,
        "aria-controls": open && isHere ? id : undefined,
        onMouseDown(event) {
          onMouseDown?.(event);
          press.onMouseDown(event);
        },
        onClick(event) {
          onClick?.(event);
          press.onClick(event);
        },
        onKeyDown(event) {
          onKeyDown?.(event);
          press.onKeyDown(event);
        },
      })}
      {open ? draw({ id, items, label, align, by, held, opener, setOpen }) : null}
    </>
  );
}

/** An element of the app may be anything, such as a link. */
type TriggerProps = HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> | undefined };
