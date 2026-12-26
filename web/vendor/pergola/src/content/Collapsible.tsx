import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../controls/Button";
import { IconChevronRight } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface CollapsibleProps {
  /** What the toggle says. It may hold text, a count or badges, but nothing that can be clicked. */
  summary: ReactNode;
  /** Links and buttons on the same line, beside the toggle and not inside it. */
  actions?: ReactNode | undefined;
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /**
   * "row" is a full-width bar with a line under it. "text" is a small button in the flow of a page.
   * Defaults to "row".
   */
  look?: "row" | "text" | undefined;
  /** Keeps closed content in the page, so a half-typed form survives. Defaults to false. */
  keepMounted?: boolean | undefined;
  children: ReactNode;
}

/** Content behind a toggle. Closed content is not in the page unless it is asked to stay. */
export function Collapsible({
  summary,
  actions,
  open: given,
  defaultOpen = false,
  onOpenChange,
  look = "row",
  keepMounted = false,
  children,
}: CollapsibleProps): ReactElement {
  const text = useText();
  const bodyId = useId();
  const [own, setOwn] = useState(defaultOpen);
  const open = given ?? own;
  const present = open || keepMounted;
  return (
    <div className="pg-collapsible" data-look={look} data-open={open || undefined}>
      <div className="pg-collapsible-head">
        <button
          type="button"
          className="pg-collapsible-toggle"
          aria-expanded={open}
          aria-controls={present ? bodyId : undefined}
          onClick={() => {
            setOwn(!open);
            onOpenChange?.(!open);
          }}
        >
          <IconChevronRight size={14} className="pg-collapsible-chevron" />
          <span className="pg-collapsible-summary">{text(summary)}</span>
        </button>
        {actions ? <div className="pg-collapsible-actions">{actions}</div> : null}
      </div>
      {present ? (
        <div className="pg-collapsible-body" id={bodyId} hidden={!open}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

export interface LineClampProps {
  /** How many lines show before "Show all". */
  lines: number;
  /** Keep it above a row that is drawn anew, so that an opened text stays open. */
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  children: ReactNode;
}

/** Long text cut to a few lines. The button appears only when something is hidden. */
export function LineClamp({
  lines,
  open: given,
  defaultOpen = false,
  onOpenChange,
  children,
}: LineClampProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const textId = useId();
  const box = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState(defaultOpen);
  const open = given ?? own;
  const [cut, setCut] = useState(false);

  // Open text has nothing hidden to measure, so the button stays until it is closed again.
  const measure = () => {
    const node = box.current;
    if (node && !open) setCut(node.scrollHeight > node.clientHeight + 1);
  };
  const latest = useRef(measure);
  useLayoutEffect(() => {
    latest.current = measure;
    measure();
  });
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const again = () => latest.current();
    const observer = new ResizeObserver(again);
    observer.observe(node);
    const { fonts } = document;
    fonts?.addEventListener("loadingdone", again);
    return () => {
      observer.disconnect();
      fonts?.removeEventListener("loadingdone", again);
    };
  }, []);

  return (
    <div className="pg-clamp">
      <div
        ref={box}
        id={textId}
        className="pg-clamp-text"
        data-open={open || undefined}
        style={{ "--pg-clamp-lines": lines } as CSSProperties}
      >
        {text(children)}
      </div>
      {cut || open ? (
        <Button
          variant="link"
          className="pg-clamp-more"
          aria-expanded={open}
          aria-controls={textId}
          onClick={() => {
            setOwn(!open);
            onOpenChange?.(!open);
          }}
        >
          {open ? labels.showLess : labels.showAll}
        </Button>
      ) : null}
    </div>
  );
}
