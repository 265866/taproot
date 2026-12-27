import type { CSSProperties, ReactElement } from "react";
import type { Tone } from "../lib/types";
import { useText } from "../provider/text";

export interface StatusDotProps {
  tone?: Tone | undefined;
  /** A color of the app's own, such as a network's. It replaces the tone. */
  color?: string | undefined;
  /** What it means, when no words beside it say so. Without one it is hidden from screen readers. */
  label?: string | undefined;
  /** "ring" is hollow, for unknown. "halo" adds a glow, for something down. Defaults to "solid". */
  shape?: "solid" | "ring" | "halo" | undefined;
  /** Beats slowly, for something running now. */
  pulse?: boolean | undefined;
  /** 6 or 8px. Defaults to "sm". */
  size?: "sm" | "md" | undefined;
}

/** A dot of color beside words, or alone with a label. */
export function StatusDot({
  tone,
  color,
  label,
  shape,
  pulse,
  size,
}: StatusDotProps): ReactElement {
  const text = useText();
  return drawDot(
    { tone, color, shape, pulse, size },
    label === undefined ? undefined : { role: "img", "aria-label": text(label) },
  );
}

/** Uses no hook, so that `StatusLabel` may call it for one look and not for another. */
export function drawDot(
  {
    tone = "neutral",
    color,
    shape = "solid",
    pulse = false,
    size = "sm",
  }: Omit<StatusDotProps, "label">,
  meaning: { role: string; "aria-label": string } | undefined,
): ReactElement {
  return (
    <span
      {...(meaning ?? { "aria-hidden": true })}
      className="pg-dot"
      data-tone={tone}
      data-shape={shape}
      data-size={size}
      data-pulse={pulse || undefined}
      style={color === undefined ? undefined : ({ "--pg-tone": color } as CSSProperties)}
    />
  );
}
