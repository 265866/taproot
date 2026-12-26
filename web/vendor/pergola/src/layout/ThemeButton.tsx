import type { ReactElement } from "react";
import { IconButton } from "../controls/IconButton";
import { type IconComponent, IconMonitor, IconMoon, IconSun } from "../lib/icons";
import { useLabels } from "../provider/context";
import type { ThemeChoice } from "../theme/script";
import { useTheme } from "../theme/useTheme";

/** The icon of each choice, and which of the labels is its name. */
export const THEMES = {
  dark: { Icon: IconMoon, label: "themeDark" },
  light: { Icon: IconSun, label: "themeLight" },
  auto: { Icon: IconMonitor, label: "themeAuto" },
} as const satisfies Record<ThemeChoice, { Icon: IconComponent; label: string }>;

export const THEME_CHOICES: readonly ThemeChoice[] = ["dark", "light", "auto"];

/** One icon that steps through the choices. By itself, because the sidebar needs no more of `ThemeSwitch`. */
export function ThemeButton({
  choices = THEME_CHOICES,
}: {
  choices?: readonly ThemeChoice[] | undefined;
}): ReactElement {
  const labels = useLabels();
  const { choice, setChoice } = useTheme();
  const { Icon, label } = THEMES[choice];
  const next = choices[(choices.indexOf(choice) + 1) % choices.length] ?? choice;
  return (
    <IconButton
      size="sm"
      icon={<Icon size={14} />}
      label={`${labels.theme}: ${labels[label]}`}
      onClick={() => setChoice(next)}
    />
  );
}
