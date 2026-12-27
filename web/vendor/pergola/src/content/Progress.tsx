import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { Tone } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface ProgressProps {
  /** From 0 to `max`. Null means it is running and nobody knows how far. */
  value: number | null;
  /** Defaults to 1. */
  max?: number | undefined;
  /** What is progressing, for a screen reader. Write it on the page beside the bar. */
  label: string;
  /** Written at the end, such as "3 of 8". Without it, only a screen reader says the percent. */
  valueText?: string | undefined;
  /** 2, 4 or 8px. Defaults to "md". */
  size?: "sm" | "md" | "lg" | undefined;
}

/** For a screen reader. A share of the scale times the scale would make 28.000000000000004 of 28. */
const within = (value: number | null, max: number) => Math.min(Math.max(value || 0, 0), max);

/** How far a job has come. For how full something is, use `Meter`. */
export function Progress({
  value,
  max = 1,
  label,
  valueText,
  size = "md",
}: ProgressProps): ReactElement {
  const text = useText();
  const share = shareOf(value, max);
  return (
    <div className="pg-progress" data-size={size}>
      <div
        className="pg-progress-track"
        role="progressbar"
        aria-label={text(label)}
        aria-valuemin={0}
        aria-valuemax={share === null ? undefined : max}
        aria-valuenow={share === null ? undefined : within(value, max)}
        aria-valuetext={text(valueText)}
        data-unknown={share === null || undefined}
      >
        <div
          className="pg-progress-fill"
          style={share === null ? undefined : { width: percent(share) }}
        />
      </div>
      {valueText ? (
        <span className="pg-progress-text" aria-hidden="true">
          {text(valueText)}
        </span>
      ) : null}
    </div>
  );
}

/** From 0 to 1, or null for anything that is not a share of something. */
function shareOf(value: number | null, max: number): number | null {
  if (value === null || !(max > 0) || !Number.isFinite(value)) return null;
  return Math.min(1, Math.max(0, value / max));
}

const percent = (share: number): string => `${share * 100}%`;

export interface MeterPart {
  id: string;
  /** What this part is, for the legend. */
  label: string;
  value: number;
  tone?: Tone | undefined;
  /** A color of the app's own. */
  color?: string | undefined;
  /** Drawn with stripes, for something that is there but cannot be used. */
  striped?: boolean | undefined;
}

export interface MeterProps {
  /** From 0 to `max`, or the parts that add up. Null means unknown, and draws an empty track. */
  value: number | null | readonly MeterPart[];
  /** Defaults to 1. */
  max?: number | undefined;
  label: string;
  hideLabel?: boolean | undefined;
  /** The value in words: "412 of 500 GB". */
  valueText?: string | undefined;
  /**
   * Where it turns amber and red. With `warning` above `danger`, low is bad. With `warning` below
   * `danger`, high is bad.
   */
  thresholds?: { warning: number; danger: number } | undefined;
  /** Fixes the tone instead. A full bar is never green unless this says so. */
  tone?: Tone | undefined;
  color?: string | undefined;
  /** A mark on the track, such as the point where alerts start. */
  marker?: { value: number; label: string } | undefined;
  size?: "sm" | "md" | "lg" | undefined;
  /** A line of facts under it. */
  note?: ReactNode | undefined;
}

/** How full or how healthy something is. */
export function Meter({
  value,
  max = 1,
  label,
  hideLabel = false,
  valueText,
  thresholds,
  tone,
  color,
  marker,
  size = "md",
  note,
}: MeterProps): ReactElement {
  const text = useText();
  const labels = useLabels();
  const parts = typeof value === "object" && value !== null ? value : null;
  const total = parts
    ? parts.reduce((sum, part) => sum + Math.max(0, part.value), 0)
    : (value as number | null);
  // Parts that add up to more than `max` still keep their sizes beside each other.
  const scale = parts && total !== null ? Math.max(max, total) : max;
  const share = shareOf(total, scale);
  const words = share === null ? (valueText ?? labels.unknown) : valueText;
  const spoken = words ?? (parts ? parts.map((part) => part.label).join(", ") : undefined);
  const mark = marker ? shareOf(marker.value, scale) : null;
  const shownTone = tone ?? (share === null ? undefined : toneOf(total, thresholds));

  return (
    <div className="pg-meter" data-size={size} data-tone={shownTone}>
      {hideLabel && !words ? null : (
        <div className="pg-meter-head" aria-hidden="true">
          {hideLabel ? null : <span className="pg-meter-label">{text(label)}</span>}
          {words ? (
            <span className="pg-meter-value" data-unknown={share === null || undefined}>
              {text(words)}
            </span>
          ) : null}
        </div>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a <meter> cannot hold parts or a marker. */}
      <div
        className="pg-meter-track"
        role="meter"
        aria-label={text(label)}
        aria-valuemin={0}
        aria-valuemax={scale}
        aria-valuenow={within(total, scale)}
        aria-valuetext={text(spoken)}
        data-unknown={share === null || undefined}
      >
        {share === null ? null : parts ? (
          parts.map((part, index) => (
            <span
              key={part.id}
              className="pg-meter-part"
              {...partLook(part)}
              style={{ ...partColor(part, index), width: percent(shareOf(part.value, scale) ?? 0) }}
            />
          ))
        ) : (
          <span
            className="pg-meter-fill"
            style={{ width: percent(share), ...(color ? { background: color } : {}) }}
          />
        )}
        {mark === null ? null : (
          <span className="pg-meter-marker" style={{ insetInlineStart: percent(mark) }} />
        )}
      </div>
      {parts || mark !== null ? (
        <ul className="pg-meter-legend">
          {parts?.map((part, index) => (
            <li className="pg-meter-entry" key={part.id}>
              <span
                className="pg-meter-swatch"
                {...partLook(part)}
                style={partColor(part, index)}
              />
              {text(part.label)}
            </li>
          ))}
          {marker && mark !== null ? (
            <li className="pg-meter-entry">
              <span className="pg-meter-swatch" data-marker="" />
              {text(marker.label)}
            </li>
          ) : null}
        </ul>
      ) : null}
      {note ? <div className="pg-meter-note">{text(note)}</div> : null}
    </div>
  );
}

const partLook = (part: MeterPart) => ({
  "data-tone": part.tone,
  "data-striped": part.striped || undefined,
});

/** A part without a tone or a color of its own takes the next color of the series. */
const partColor = (part: MeterPart, index: number): CSSProperties => {
  if (part.color === undefined && part.tone !== undefined) return {};
  return { "--pg-tone": part.color ?? `var(--pg-series-${(index % 8) + 1})` } as CSSProperties;
};

/** The order of the two limits says which end is bad. */
function toneOf(value: number | null, limits: MeterProps["thresholds"]): Tone | undefined {
  if (value === null || !limits) return undefined;
  const { warning, danger } = limits;
  const past = (limit: number) => (warning > danger ? value <= limit : value >= limit);
  return past(danger) ? "danger" : past(warning) ? "warning" : undefined;
}
