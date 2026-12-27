import { isValidElement, type ReactElement, type ReactNode } from "react";

/**
 * Stands in for a part that has a contract but no code yet. `bun run stubs` lists what still uses
 * it, and the release check refuses a package that contains one.
 */
export function stub(name: string, props: object, inline = false): ReactElement {
  const children = "children" in props ? (props.children as ReactNode) : null;
  const shown = typeof children === "string" || isValidElement(children) || Array.isArray(children);
  const Tag = inline ? "span" : "div";
  return (
    <Tag className={inline ? "pg-stub pg-stub-inline" : "pg-stub"} data-pg-stub={name}>
      {name}
      {shown ? children : null}
    </Tag>
  );
}

/** The same, for a function or hook. */
export function notBuilt(name: string, ..._args: unknown[]): never {
  throw new Error(`pergola: ${name} is not built yet`);
}
