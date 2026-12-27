import { toPatch } from "./patch";

/** What to send. Every server's own response is made from these three. */
export interface PollAnswer {
  status: 200 | 304;
  headers: Record<string, string>;
  /** Null for 304. */
  body: string | null;
}

export interface PollQuestion {
  /** What is asked for, and for whom: "overview:robin". Two people never share one. */
  key: string;
  /** The answer now, as `JSON.stringify` writes it. */
  data: unknown;
  /** The request's `If-None-Match` header. */
  ifNoneMatch: string | null | undefined;
  /** The request's `Accept` header. */
  accept: string | null | undefined;
}

interface Version {
  tag: string;
  text: string;
}

/** 53 bits of the text (cyrb53), in plain arithmetic, for an engine without `crypto`. */
function hash(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}${text.length.toString(36)}`;
}

const PATCH = "application/json-patch+json";

/** How much an `Accept` header wants a type that it names, from 0 to 1. */
function wish(accept: string, type: string): number {
  for (const range of accept.toLowerCase().split(",")) {
    const [name, ...rest] = range.split(";").map((part) => part.trim());
    if (name !== type) continue;
    const quality = rest.find((part) => part.startsWith("q="));
    // What cannot be read is taken for a no.
    return quality === undefined ? 1 : Number(quality.slice(2)) || 0;
  }
  return 0;
}

// Only who names the type can read changes, so a star does not mean it.
function takesPatch(accept: string | null | undefined): boolean {
  const wanted = wish(accept ?? "", PATCH);
  return wanted > 0 && wanted >= wish(accept ?? "", "application/json");
}

/**
 * Answers polls with as little as it can: nothing when the asker has the data already, what changed
 * when it has one of the last versions, and else all of it. It works in any JavaScript server, and
 * keeps the last `versions` of the `keys` asked for last in memory.
 */
export function answerPolls(
  options: { versions?: number | undefined; keys?: number | undefined } = {},
): (question: PollQuestion) => PollAnswer {
  const { versions = 4, keys = 100 } = options;
  const kept = new Map<string, Version[]>();

  return ({ key, data, ifNoneMatch, accept }) => {
    const text = JSON.stringify(data) ?? "null";
    const before = kept.get(key) ?? [];
    let now = before[0];
    if (now?.text !== text) now = { tag: `"${hash(text)}"`, text };
    // Used last, so the keys to forget are at the front.
    kept.delete(key);
    kept.set(key, [now, ...before.filter(({ tag }) => tag !== now.tag)].slice(0, versions));
    for (const oldest of kept.keys()) {
      if (kept.size <= keys) break;
      kept.delete(oldest);
    }

    const has = (ifNoneMatch ?? "").split(",").map((tag) => tag.trim().replace(/^W\//, ""));
    const headers = { ETag: now.tag, "Cache-Control": "private, no-cache", Vary: "Accept" };
    // A star means any version, and there always is one.
    if (has.includes(now.tag) || ifNoneMatch?.trim() === "*")
      return { status: 304, headers, body: null };

    const base = before.find(({ tag }) => has.includes(tag));
    if (base && takesPatch(accept)) {
      const body = JSON.stringify(toPatch(JSON.parse(base.text), JSON.parse(text)));
      if (body.length < text.length / 2) {
        return {
          status: 200,
          headers: {
            ...headers,
            // It means something only to this asker, so nothing on the way may keep it.
            "Cache-Control": "no-store",
            "Content-Type": PATCH,
            "Delta-Base": base.tag,
          },
          body,
        };
      }
    }
    return { status: 200, headers: { ...headers, "Content-Type": "application/json" }, body: text };
  };
}
