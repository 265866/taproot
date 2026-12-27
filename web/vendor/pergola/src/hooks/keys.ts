/** One press in a shortcut: a key and what is held with it. */
export interface KeyStep {
  /** A letter in lower case, a character, or a name such as "escape". */
  key: string;
  mod: boolean;
  control: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

const HELD: Readonly<Record<string, "mod" | "control" | "meta" | "alt" | "shift">> = {
  mod: "mod",
  ctrl: "control",
  control: "control",
  meta: "meta",
  cmd: "meta",
  command: "meta",
  alt: "alt",
  option: "alt",
  shift: "shift",
};
const NAMES: Readonly<Record<string, string>> = { space: " ", esc: "escape" };
const parsed = new Map<string, readonly KeyStep[]>();

function parseStep(text: string): KeyStep {
  const step = { key: "", mod: false, control: false, meta: false, alt: false, shift: false };
  // "+" is a key as well as the mark between keys: "+", "Mod++".
  const plus = text.endsWith("+");
  const names = (plus ? text.slice(0, -1) : text).split("+").filter(Boolean);
  const last = plus ? "+" : (names.pop() ?? "");
  for (const name of names) {
    const which = HELD[name.toLowerCase()];
    if (!which)
      throw new Error(`pergola: "${name}" in the shortcut "${text}" is not a key to hold`);
    step[which] = true;
  }
  if (/^[A-Z]$/.test(last) && names.length === 0) step.shift = true;
  const lower = last.toLowerCase();
  return { ...step, key: NAMES[lower] ?? lower };
}

/** "g o" as two steps, and "Mod+k" as one. */
export function parseKeys(keys: string): readonly KeyStep[] {
  let steps = parsed.get(keys);
  if (!steps) {
    steps = keys.trim().split(/\s+/).map(parseStep);
    if (steps.length > 2 || steps.some(({ key }) => key === "")) {
      throw new Error(`pergola: the shortcut "${keys}" is not one key or two`);
    }
    parsed.set(keys, steps);
  }
  return steps;
}

export function isMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iP(?:hone|ad|od)/.test(navigator.platform);
}

/**
 * The character pressed, or "" for a named key. On a keyboard for another script, and with Option on
 * a Mac, a letter key gives another character, so the key's place decides which letter it is.
 */
export function pressedChar(event: KeyboardEvent): string {
  const { key, code } = event;
  if (key !== "Dead" && [...key].length !== 1) return "";
  if (key !== "Dead" && key.charCodeAt(0) < 128) return key;
  const [, letter] = /^Key([A-Z])$/.exec(code) ?? [];
  return letter?.toLowerCase() ?? key;
}

export function matchesStep(step: KeyStep, event: KeyboardEvent): boolean {
  const char = pressedChar(event);
  if ((char || event.key).toLowerCase() !== step.key) return false;
  const mac = isMac();
  const control = step.control || (step.mod && !mac);
  const meta = step.meta || (step.mod && mac);
  const symbol = char !== "" && !/^[a-z ]$/i.test(char);
  // Many keyboards need AltGr or Option to type a character such as "[" at all.
  const typed =
    symbol &&
    !(control || meta || step.alt) &&
    (event.getModifierState("AltGraph") || (mac && event.altKey && !event.ctrlKey));
  if (event.metaKey !== meta) return false;
  if (!typed && (event.ctrlKey !== control || event.altKey !== step.alt)) return false;
  // And whether "?" needs Shift depends on the keyboard too.
  return symbol && !step.shift ? true : event.shiftKey === step.shift;
}
