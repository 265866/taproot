import { Fragment, type ReactElement, type ReactNode, useSyncExternalStore } from "react";
import { type Shortcut, useShortcutList } from "../hooks/useShortcuts";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { DialogFrame } from "./DialogFrame";
import { isGiven } from "./field";

export interface ShortcutSheetProps {
  open: boolean;
  onClose: () => void;
  /** Defaults to every shortcut that is active now. */
  shortcuts?: readonly Pick<Shortcut, "keys" | "label" | "group">[] | undefined;
  /** Extra text under the list. */
  note?: ReactNode | undefined;
}

type Listed = Pick<Shortcut, "keys" | "label" | "group">;

/** The list of shortcuts, in a dialog. The app opens it from "?" and from a button. */
export function ShortcutSheet({
  open,
  onClose,
  shortcuts,
  note,
}: ShortcutSheetProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  return (
    <DialogFrame open={open} onClose={onClose} closeOnOutside title={labels.shortcuts} size="sm">
      {shortcuts ? <List shortcuts={shortcuts} /> : <Active />}
      {isGiven(note) ? <p className="pg-shortcuts-note">{text(note)}</p> : null}
    </DialogFrame>
  );
}

function Active(): ReactElement {
  return <List shortcuts={useShortcutList()} />;
}

function List({ shortcuts }: { shortcuts: readonly Listed[] }): ReactElement {
  const labels = useLabels();
  const text = useText();
  const groups = new Map<string, Listed[]>();
  for (const shortcut of shortcuts) {
    const name = shortcut.group ?? "";
    groups.set(name, [...(groups.get(name) ?? []), shortcut]);
  }
  return (
    <div className="pg-shortcuts">
      {[...groups].map(([name, list]) => (
        <section className="pg-shortcuts-group" key={name}>
          {name ? <h3 className="pg-shortcuts-title">{text(name)}</h3> : null}
          <dl className="pg-shortcuts-list">
            {list.map(({ keys, label }) => {
              const ways = typeof keys === "string" ? [keys] : keys;
              return (
                <div className="pg-shortcuts-row" key={`${ways.join()} ${label}`}>
                  <dt className="pg-shortcuts-label">{text(label)}</dt>
                  <dd className="pg-shortcuts-keys">
                    {ways.map((way, index) => (
                      <Fragment key={way}>
                        {index > 0 ? (
                          <span className="pg-shortcuts-or"> {labels.keyOr} </span>
                        ) : null}
                        <Keys keys={way} />
                      </Fragment>
                    ))}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}

const never = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** One key or combination, drawn as keys. */
export function Keys({ keys }: { keys: string }): ReactElement {
  const labels = useLabels();
  // A server cannot know the platform. The browser corrects it right after the first paint.
  const mac = useSyncExternalStore(never, isMac, () => false);
  const names: Record<string, string> = mac
    ? { ...labels.keyNames, ...labels.keyNamesMac }
    : labels.keyNames;
  return (
    <span className="pg-keys">
      {keys.split(" ").map((step, index) => {
        // A plus at the end is the key itself.
        const together = step.split(/\+(?!$)/);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same key may come twice in a row.
          <Fragment key={index}>
            {index > 0 ? <span className="pg-keys-then"> {labels.keyThen} </span> : null}
            {together.map((key, place) => (
              <Fragment key={key}>
                {place > 0 ? <span className="pg-sr-only"> + </span> : null}
                <kbd className="pg-key">
                  {names[key] ?? (together.length > 1 ? key.toUpperCase() : key)}
                </kbd>
              </Fragment>
            ))}
          </Fragment>
        );
      })}
    </span>
  );
}
