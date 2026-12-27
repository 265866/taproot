import {
  type FormEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Callout } from "../content/Callout";
import { Spinner } from "../content/Spinner";
import { Button } from "../controls/Button";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { type Brand, toBrand } from "./Sidebar";
import { MAIN_ID } from "./SkipLink";

export interface SignInScreenProps {
  brand: string | Brand;
  /** The page's main heading: "Sign in", "Waiting for approval". */
  title: string;
  /** The window's title. Defaults to the title and the brand. */
  documentTitle?: string | undefined;
  /** A sentence under it. */
  children?: ReactNode | undefined;
  /** The app's fields. Without them it is a message, such as "This device is not allowed". */
  fields?: ReactNode | undefined;
  /**
   * Runs on submit. The button is busy until it settles, and an error it throws is shown. Without
   * fields it is a button alone, such as "Try again".
   */
  onSubmit?: (() => Promise<void>) | undefined;
  /** Defaults to the "signIn" label. */
  action?: string | undefined;
  busyLabel?: string | undefined;
  /** Why signing in failed, or why the person was signed out. */
  error?: string | null | undefined;
  /** Above the fields: how to set the app up for the first time. */
  notice?: ReactNode | undefined;
  /** Shown instead of the button while the app connects. */
  waiting?: string | undefined;
  /** Under the card: a link to the docs. */
  footer?: ReactNode | undefined;
}

const FIRST_FIELD =
  ':is(input:not([type="hidden"], [readonly]), textarea:not([readonly]), select):not([disabled])';

/**
 * A card in the middle of the screen, without the app's frame. It holds no idea of what a
 * credential is. The same class names work in static HTML with static.css.
 */
export function SignInScreen({
  brand,
  title,
  documentTitle,
  children,
  fields,
  onSubmit,
  action,
  busyLabel,
  error,
  notice,
  waiting,
  footer,
}: SignInScreenProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const form = useRef<HTMLFormElement>(null);
  const running = useRef(false);
  /** What had focus as it was sent, until somebody types on or leaves it. */
  const waits = useRef<Element | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { name, mark } = toBrand(brand);
  const windowTitle = text(documentTitle ?? (title === name ? name : `${title} · ${name}`));

  useEffect(() => {
    document.title = windowTitle;
  }, [windowTitle]);

  useEffect(() => {
    // The answer may be slow. Whoever has typed on or gone elsewhere stays there.
    if (failure === null || waits.current !== document.activeElement) return;
    const field = form.current?.querySelector<HTMLElement>(FIRST_FIELD);
    field?.focus();
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.select();
  }, [failure]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (running.current || waiting !== undefined) return;
    running.current = true;
    waits.current = document.activeElement;
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit?.();
    } catch (thrown) {
      const message = thrown instanceof Error ? thrown.message : String(thrown ?? "");
      setFailure(message.trim() ? message : labels.signInFailed);
    }
    running.current = false;
    setBusy(false);
  };

  // Gone during the next try, so the same words are announced again if it fails.
  const problem = busy ? null : (failure ?? error);
  const alert = problem ? (
    <Callout tone="danger" announce="now">
      {text(problem)}
    </Callout>
  ) : null;
  const wait =
    waiting === undefined ? null : (
      <div className="pg-sign-in-waiting">
        <Spinner label={waiting} />
      </div>
    );

  return (
    <main className="pg-sign-in" id={MAIN_ID} tabIndex={-1}>
      <div className="pg-sign-in-card">
        <div className="pg-sign-in-brand">
          <span className="pg-sign-in-mark" aria-hidden="true">
            {mark ?? name.charAt(0).toUpperCase()}
          </span>
          <span className="pg-sign-in-name">{text(name)}</span>
        </div>
        <h1 className="pg-sign-in-title" tabIndex={-1}>
          {text(title)}
        </h1>
        {children ? <div className="pg-sign-in-body">{text(children)}</div> : null}
        {notice ? (
          <Callout tone="info" announce="off">
            {text(notice)}
          </Callout>
        ) : null}
        {fields || onSubmit ? (
          <form
            className="pg-sign-in-form"
            onSubmit={submit}
            onInput={() => {
              waits.current = null;
            }}
            onBlur={({ target }) => {
              // With the whole window it only pauses. The browser gives it back.
              if (target !== document.activeElement) waits.current = null;
            }}
            ref={form}
          >
            {fields}
            {alert}
            {wait ?? (
              <Button
                type="submit"
                variant="primary"
                block
                busy={busy}
                busyLabel={busyLabel ?? (action === undefined ? labels.signingIn : undefined)}
              >
                {action ?? labels.signIn}
              </Button>
            )}
          </form>
        ) : (
          <>
            {alert}
            {wait}
          </>
        )}
      </div>
      {footer ? <div className="pg-sign-in-footer">{text(footer)}</div> : null}
    </main>
  );
}
