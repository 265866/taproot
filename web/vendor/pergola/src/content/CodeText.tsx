import {
  type CSSProperties,
  Fragment,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { CopyButton } from "../controls/CopyButton";
import { useText } from "../provider/text";

export interface CodeTextProps {
  /** Shown exactly as given, with ligatures off. */
  children: ReactNode;
  /** "chip" has a background, for code inside a sentence. Defaults to "plain". */
  look?: "plain" | "chip" | undefined;
  muted?: boolean | undefined;
  /**
   * "wrap" breaks anywhere. "middle" cuts the middle when it does not fit, for text without markup,
   * and never belongs on an address, a hash or a key a person must check. Defaults to "wrap".
   */
  overflow?: "wrap" | "nowrap" | "middle" | undefined;
  /** One click selects all of it. */
  selectAll?: boolean | undefined;
}

/** An id, a path or a number in the code font. */
export function CodeText({
  children,
  look = "plain",
  muted = false,
  overflow = "wrap",
  selectAll = false,
}: CodeTextProps): ReactElement {
  const text = useText();
  const shown = text(children);
  const words =
    typeof shown === "string" || typeof shown === "number"
      ? String(shown)
      : Array.isArray(shown) && shown.every((one) => typeof one !== "object")
        ? shown.join("")
        : null;
  const cut = overflow === "middle" && words !== null;
  return (
    <code
      className="pg-code"
      data-look={look}
      data-muted={muted || undefined}
      data-overflow={overflow === "middle" && !cut ? "wrap" : overflow}
      data-select-all={selectAll || undefined}
      title={cut ? words : undefined}
      translate="no"
    >
      {cut ? <Halves words={words} /> : shown}
    </code>
  );
}

const TAIL = 12;

/**
 * The start gives way with an ellipsis, and the end always shows. The browser decides whether the
 * cut is needed, so nothing is measured, and the page holds the whole text for copying.
 */
function Halves({ words }: { words: string }): ReactElement {
  const letters = Array.from(words);
  const tail = Math.min(TAIL, Math.floor(letters.length / 2));
  const start = letters.slice(0, letters.length - tail).join("");
  return (
    <>
      <span
        className="pg-code-start"
        style={tail === TAIL ? undefined : ({ "--pg-code-tail": `${tail}ch` } as CSSProperties)}
      >
        {start}
      </span>
      <span className="pg-code-end">{letters.slice(letters.length - tail).join("")}</span>
    </>
  );
}

export interface CodeBlockProps {
  code: string;
  title?: string | undefined;
  /** Shows a copy button. Defaults to true. */
  copy?: boolean | undefined;
  /** Pixels before it scrolls. */
  maxHeight?: number | undefined;
  /** Breaks long lines instead of scrolling sideways. Defaults to true. */
  wrap?: boolean | undefined;
  /** Hides secrets, in what is shown and in what is copied. */
  redact?: ((code: string) => string) | undefined;
}

/** A block of code or raw data. Spaces and line ends stay as they are. */
export function CodeBlock({
  code,
  title,
  copy = true,
  maxHeight,
  wrap = true,
  redact,
}: CodeBlockProps): ReactElement {
  const text = useText();
  const body = useRef<HTMLPreElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const safe = redact ? redact(code) : code;

  // Only a block that scrolls is a stop for the Tab key, which is how arrow keys reach it.
  useEffect(() => {
    const block = body.current;
    if (!block) return;
    const measure = () =>
      setScrolls(
        block.scrollHeight > block.clientHeight + 1 || block.scrollWidth > block.clientWidth + 1,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(block);
    if (block.firstElementChild) observer.observe(block.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="pg-code-block">
      {title !== undefined || copy ? (
        <div className="pg-code-head">
          <span className="pg-code-title">{text(title)}</span>
          {copy ? <CopyButton size="sm" value={safe} /> : null}
        </div>
      ) : null}
      <pre
        ref={body}
        className="pg-code-body"
        data-wrap={wrap}
        style={maxHeight === undefined ? undefined : { maxHeight }}
        {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": text(title) } : {})}
      >
        <code className="pg-code-lines" translate="no">
          {text(safe)}
        </code>
      </pre>
    </div>
  );
}

/** Text in which `backticks` become code chips. Nothing else is read as markup. */
export function CodeSpans({ text: source }: { text: string }): ReactElement {
  const text = useText();
  // Every second piece was between backticks. One without a partner stays as it was typed.
  const pieces = source.split(/`([^`]+)`/);
  return (
    <>
      {pieces.map((piece, index) =>
        index % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: a piece is its place in the text.
          <CodeText key={index} look="chip">
            {piece}
          </CodeText>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: a piece is its place in the text.
          <Fragment key={index}>{text(piece)}</Fragment>
        ),
      )}
    </>
  );
}
