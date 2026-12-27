import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Callout } from "../content/Callout";
import { KeyValue, KeyValueRow } from "../content/KeyValue";
import { cx } from "../lib/cx";
import { IconArrowRight } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { Button } from "./Button";
import { askQuestion, cancelQuestion, questions } from "./confirmStore";
import { DialogFrame } from "./DialogFrame";
import { FormField } from "./FormField";
import { isGiven } from "./field";
import { TextField } from "./TextField";

export interface ConfirmOptions {
  /** A question that names the thing: "Delete the staging key?" */
  title: string;
  /** What will happen. Text, paragraphs or a list. */
  body?: ReactNode | undefined;
  /** Facts about the thing, shown as label and value. */
  facts?: readonly { label: string; value: ReactNode }[] | undefined;
  /** Values that will change, shown as old and new. */
  changes?: readonly { label: string; from: ReactNode; to: ReactNode }[] | undefined;
  /** A loss that cannot be undone, in a danger callout. */
  warning?: ReactNode | undefined;
  /** Says what the button does: "Delete key". Never "OK" or "Yes". */
  action: string;
  /** Defaults to the "cancel" label. */
  cancel?: string | undefined;
  /** "danger" fills the button in red. Focus starts on Cancel either way. Defaults to "normal". */
  tone?: "normal" | "danger" | undefined;
  /** Text that must be typed before the action works, such as the key's name. */
  typeToConfirm?: string | undefined;
  /** Only tells. It has one button, and it resolves to true. */
  tellOnly?: boolean | undefined;
  /**
   * Does the work with the dialog open and busy. If it throws, the message shows inside and the
   * person can try again. Without it, the dialog closes on the click.
   */
  onConfirm?: (() => Promise<void>) | undefined;
}

export interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  /** True when confirmed, false when cancelled. Called once per opening. */
  onResult: (confirmed: boolean) => void;
}

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error);

interface QuestionProps extends ConfirmDialogProps {
  onClosed?: (() => void) | undefined;
}

function Question({
  open,
  onResult,
  onClosed,
  title,
  body,
  facts = [],
  changes = [],
  warning,
  action,
  cancel,
  tone = "normal",
  typeToConfirm,
  tellOnly = false,
  onConfirm,
}: QuestionProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const id = useId();
  const first = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One opening gets one answer, however many times the button is pressed.
  const turn = useRef({ answered: true });
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTyped("");
      setBusy(false);
      setError(null);
    }
  }
  useEffect(() => {
    if (!open) return;
    const current = { answered: false };
    turn.current = current;
    return () => {
      current.answered = true;
    };
  }, [open]);

  const answer = (confirmed: boolean) => {
    if (turn.current.answered) return;
    turn.current.answered = true;
    onResult(confirmed);
  };

  const run = async () => {
    const { current } = turn;
    if (current.answered || busy) return;
    if (!onConfirm) {
      answer(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      if (!current.answered) answer(true);
    } catch (problem) {
      if (!current.answered) setError(messageOf(problem));
    }
    if (turn.current === current) setBusy(false);
  };

  const waiting = typeToConfirm !== undefined && typed !== typeToConfirm;
  const hasBody =
    isGiven(body) ||
    facts.length > 0 ||
    changes.length > 0 ||
    isGiven(warning) ||
    typeToConfirm !== undefined ||
    error !== null;

  return (
    <DialogFrame
      alert
      className="pg-confirm"
      size="sm"
      open={open}
      onClose={() => answer(tellOnly)}
      onClosed={onClosed}
      closeOnOutside
      busy={busy}
      title={title}
      initialFocus={first}
      describedBy={cx(isGiven(body) && `${id}body`, isGiven(warning) && `${id}warning`)}
      footer={
        <>
          {tellOnly ? null : (
            <Button ref={first} disabled={busy} onClick={() => answer(false)}>
              {cancel ?? labels.cancel}
            </Button>
          )}
          <Button
            ref={tellOnly ? first : undefined}
            variant={tone === "danger" ? "danger" : "primary"}
            busy={busy}
            disabled={waiting}
            onClick={run}
          >
            {action}
          </Button>
        </>
      }
    >
      {hasBody ? (
        <div className="pg-confirm-content">
          {isGiven(body) ? (
            <div className="pg-confirm-text" id={`${id}body`}>
              {text(body)}
            </div>
          ) : null}
          {facts.length > 0 ? (
            <KeyValue>
              {facts.map((fact) => (
                <KeyValueRow key={fact.label} label={fact.label}>
                  {fact.value}
                </KeyValueRow>
              ))}
            </KeyValue>
          ) : null}
          {changes.length > 0 ? (
            <KeyValue>
              {changes.map((change) => (
                <KeyValueRow key={change.label} label={change.label}>
                  <span className="pg-confirm-change">
                    <del className="pg-confirm-from">{text(change.from)}</del>
                    <IconArrowRight size={12} />
                    <ins className="pg-confirm-to">{text(change.to)}</ins>
                  </span>
                </KeyValueRow>
              ))}
            </KeyValue>
          ) : null}
          {isGiven(warning) ? (
            <div className="pg-confirm-warning" id={`${id}warning`}>
              <Callout tone="danger" announce="off">
                {warning}
              </Callout>
            </div>
          ) : null}
          {typeToConfirm === undefined ? null : (
            <FormField label={labels.typeToConfirm(typeToConfirm)}>
              <TextField
                value={typed}
                onValueChange={setTyped}
                readOnly={busy}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
              />
            </FormField>
          )}
          {error === null ? null : <Callout tone="danger">{error}</Callout>}
        </div>
      ) : null}
    </DialogFrame>
  );
}

/** Asks before something that matters. Enter in it never confirms by accident. */
export function ConfirmDialog(props: ConfirmDialogProps): ReactElement {
  return <Question {...props} />;
}

/**
 * Asks from code, outside React too. Resolves to true when confirmed. Asking again while one is
 * open cancels the first. Needs one `ConfirmHost` on the page, and rejects without one.
 */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  return askQuestion(options);
}

/** Cancels the open question, such as when the person is signed out. */
export function cancelConfirm(): void {
  cancelQuestion();
}

/** Shows what `confirm()` asks. Put one inside the provider. */
export function ConfirmHost(): ReactElement | null {
  const asked = useSyncExternalStore(questions.subscribe, questions.get, questions.getServer);
  useEffect(() => questions.attach(), []);
  if (!asked) return null;
  return (
    <Question
      key={asked.id}
      {...asked.options}
      open={asked.open}
      onResult={asked.answer}
      onClosed={asked.clear}
    />
  );
}
