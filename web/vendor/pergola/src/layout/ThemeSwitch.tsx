import { type ReactElement, useId, useRef } from "react";
import { useEarly } from "../lib/hydrating";
import { useLabels } from "../provider/context";
import type { ThemeChoice } from "../theme/script";
import { useTheme } from "../theme/useTheme";
import { THEME_CHOICES, THEMES, ThemeButton } from "./ThemeButton";

export interface ThemeSwitchProps {
  /**
   * "button" is one icon that steps through the choices, as in the sidebar. "icons" and "labels"
   * show every choice at once, as on a settings page. Defaults to "button".
   */
  look?: "button" | "icons" | "labels" | undefined;
  /** Which choices to offer, in order. Defaults to dark, light and the system's. */
  choices?: readonly ThemeChoice[] | undefined;
}

/** Dark, light, or whatever the system uses. */
export function ThemeSwitch({ look = "button", choices }: ThemeSwitchProps): ReactElement {
  return look === "button" ? (
    <ThemeButton choices={choices} />
  ) : (
    <ThemeRadios look={look} choices={choices} />
  );
}

function ThemeRadios({ look, choices = THEME_CHOICES }: ThemeSwitchProps): ReactElement {
  const labels = useLabels();
  const { choice, setChoice } = useTheme();
  const name = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  useEarly(() => {
    const picked = box.current?.querySelector<HTMLInputElement>(":checked")?.value;
    const next = choices.find((option) => option === picked);
    if (next && next !== choice) setChoice(next);
  });
  const iconOnly = look === "icons";
  return (
    <fieldset ref={box} className="pg-theme-switch" data-look={look}>
      <legend className="pg-sr-only">{labels.theme}</legend>
      {choices.map((option) => {
        const { Icon, label } = THEMES[option];
        const word = labels[label];
        return (
          <label key={option} className="pg-theme-switch-choice" title={word}>
            <input
              className="pg-theme-switch-input"
              type="radio"
              name={name}
              value={option}
              checked={option === choice}
              onChange={() => setChoice(option)}
            />
            <span className="pg-theme-switch-face">
              <Icon size={14} />
              <span className={iconOnly ? "pg-sr-only" : undefined}>{word}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
