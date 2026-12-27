import { Component, type ContextType, type MouseEvent, type ReactElement } from "react";
import { useLabels } from "../provider/context";
import { isLayerOpen } from "../provider/layers";
import { AppShellContext } from "./shell";

export const MAIN_ID = "pg-main";

/** Moves focus to the page's content without touching the address, which may be a hash route. */
export function focusMain(): void {
  document.getElementById(MAIN_ID)?.focus({ preventScroll: true });
}

export interface SkipLinkProps {
  /** Takes it out of reach, while a menu covers the page. */
  inert?: boolean | undefined;
}

/** The first stop of the Tab key. `AppShell` already has one. */
export function SkipLink({ inert }: SkipLinkProps): ReactElement {
  const labels = useLabels();
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    window.scrollTo({ top: 0 });
    focusMain();
  };
  return (
    <a className="pg-skip-link" href={`#${MAIN_ID}`} inert={inert} onClick={skip}>
      {labels.skipToContent}
    </a>
  );
}

export interface RouteFocusProps {
  /** The current path without its query. Focus moves when it changes, and never on first load. */
  path: string;
  /** Scrolls to the top on a change. Turn it off when the router restores positions. Default true. */
  scroll?: boolean | undefined;
}

/** What the page was like just before the new one was drawn. */
interface Before {
  focus: Element | null;
  heading: Element | null;
  headingText: string | null;
  title: string;
}

/** How long a page may take to show its heading, and how often to look for it. */
const PATIENCE = 1000;
const STEP = 50;

function findHeading(): HTMLElement | null {
  const headings = document.querySelectorAll<HTMLElement>(`#${MAIN_ID} h1`);
  for (const heading of headings) {
    if (heading.getClientRects().length === 0) continue;
    if (getComputedStyle(heading).visibility !== "hidden") return heading;
  }
  return null;
}

/**
 * Moves focus to the new page's main heading, even when it arrives after a read, and announces the
 * title. It never takes focus from something the reader has already reached. Put one in the shell.
 */
export class RouteFocus extends Component<RouteFocusProps, { announced: string }> {
  static override contextType = AppShellContext;
  override state = { announced: "" };
  #timer: ReturnType<typeof setInterval> | undefined;

  // A field of the new page may take focus while it is drawn. Only here can the two be told apart.
  override getSnapshotBeforeUpdate(previous: RouteFocusProps): Before | null {
    if (previous.path === this.props.path) return null;
    const heading = findHeading();
    return {
      focus: document.activeElement,
      heading,
      headingText: heading?.textContent ?? null,
      title: document.title,
    };
  }

  override componentDidUpdate(_props: RouteFocusProps, _state: unknown, before?: Before | null) {
    if (before) this.#follow(before);
  }

  override componentWillUnmount() {
    clearInterval(this.#timer);
  }

  #follow(before: Before): void {
    clearInterval(this.#timer);
    this.setState({ announced: "" });
    // The reader steps through the tabs of one thing. The tab they pressed is where they are.
    const onTab =
      before.focus?.closest(".pg-tabs") != null && before.focus === document.activeElement;
    let scrolls = !onTab && this.props.scroll !== false;
    let target: HTMLElement | null = null;
    let over = onTab;
    let announced = false;
    let waited = 0;

    const shell = this.context as ContextType<typeof AppShellContext>;
    const ours = (active: Element | null) =>
      active === null ||
      active === document.body ||
      active.id === MAIN_ID ||
      active === before.focus ||
      active === target ||
      active === shell?.menuOpener.current;

    const look = (last: boolean) => {
      if (isLayerOpen()) return;
      if (scrolls) window.scrollTo({ top: 0, behavior: "instant" });
      scrolls = false;
      if (!over && !ours(document.activeElement)) over = true;
      if (!over && !target?.isConnected) {
        const heading = findHeading();
        // The old page may stay until the new one has its data. A heading that both have waits.
        const isOld =
          heading === before.heading && (heading?.textContent ?? null) === before.headingText;
        if (heading && (last || !isOld)) {
          target = heading;
          if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        } else if (last) focusMain();
      }
      const settled = over || target !== null;
      if (!announced && (last || (settled && document.title !== before.title))) {
        announced = true;
        this.setState({ announced: document.title });
      }
    };

    look(false);
    this.#timer = setInterval(() => {
      waited += STEP;
      const last = waited >= PATIENCE;
      if (last) clearInterval(this.#timer);
      look(last);
    }, STEP);
  }

  override render(): ReactElement {
    return (
      <div className="pg-sr-only" role="status">
        {this.state.announced}
      </div>
    );
  }
}
