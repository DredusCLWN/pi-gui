import {
  UI_SCALE_MAX_PERCENT,
  UI_SCALE_MIN_PERCENT,
  type ThemeMode,
  type ThemePresetId,
} from "../../../contracts/desktop-state";
import { themePresets, themeSwatches, textColorPalette } from "../../../contracts/theme";
import { useTranslation, type MessageKey } from "../../i18n";
import { useActiveTheme } from "../../ui/active-theme";
import { SettingsSegmented, SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";

const PRESET_DESCRIPTION_KEY: Record<ThemePresetId, MessageKey> = {
  default: "settings.appearance.preset.default",
  catppuccin: "settings.appearance.preset.catppuccin",
  "tokyo-night": "settings.appearance.preset.tokyo-night",
  nord: "settings.appearance.preset.nord",
  dracula: "settings.appearance.preset.dracula",
  gruvbox: "settings.appearance.preset.gruvbox",
  github: "settings.appearance.preset.github",
  vscode: "settings.appearance.preset.vscode",
};

interface SettingsAppearanceSectionProps {
  readonly uiScalePercent: number;
  readonly onSetUiScalePercent: (percent: number) => void;
  readonly themeMode: ThemeMode;
  readonly themePresetId: ThemePresetId;
  readonly enableTransparency: boolean;
  readonly textColor: string | undefined;
  readonly onSetThemeMode: (mode: ThemeMode) => void;
  readonly onSetThemePresetId: (presetId: ThemePresetId) => void;
  readonly onSetEnableTransparency: (enabled: boolean) => void;
  readonly onSetTextColor: (color: string | null) => void;
}

/**
 * Theme and interface size apply immediately: the main process re-points the
 * theme manager and zooms every window through Electron's zoom factor, so
 * none of these controls needs a save or a restart.
 */
export function SettingsAppearanceSection({
  uiScalePercent,
  onSetUiScalePercent,
  themeMode,
  themePresetId,
  enableTransparency,
  textColor,
  onSetThemeMode,
  onSetThemePresetId,
  onSetEnableTransparency,
  onSetTextColor,
}: SettingsAppearanceSectionProps) {
  const { t } = useTranslation();
  const { variant } = useActiveTheme();
  return (
    <>
      <SettingsGroup title={t("settings.appearance.groupTheme")}>
        <SettingsRow
          title={t("settings.appearance.themeLabel")}
          description={t("settings.appearance.themeMode.description")}
        >
          <SettingsSegmented<ThemeMode>
            label={t("settings.appearance.themeLabel")}
            options={[
              { value: "system", label: t("settings.appearance.mode.system") },
              { value: "light", label: t("settings.appearance.mode.light") },
              { value: "dark", label: t("settings.appearance.mode.dark") },
            ]}
            value={themeMode}
            onChange={onSetThemeMode}
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.appearance.colorPreset.title")}
          description={t("settings.appearance.colorPreset.description")}
        >
          <div
            aria-label={t("settings.appearance.colorPreset.label")}
            className="settings-theme-presets"
            role="group"
          >
            {themePresets.map((preset) => {
              const selected = preset.id === themePresetId;
              return (
                <button
                  aria-pressed={selected}
                  className={
                    selected
                      ? "settings-theme-preset settings-theme-preset--selected"
                      : "settings-theme-preset"
                  }
                  data-testid={`settings-theme-preset-${preset.id}`}
                  key={preset.id}
                  title={t(PRESET_DESCRIPTION_KEY[preset.id])}
                  type="button"
                  onClick={() => onSetThemePresetId(preset.id)}
                >
                  <span aria-hidden className="settings-theme-preset__swatches">
                    {themeSwatches(preset.id, variant).map((color) => (
                      <span
                        className="settings-theme-preset__swatch"
                        key={color}
                        style={{ background: color }}
                      />
                    ))}
                  </span>
                  <span className="settings-theme-preset__name">{preset.name}</span>
                </button>
              );
            })}
          </div>
        </SettingsRow>
        <SettingsRow
          title={t("settings.appearance.textColor.title")}
          description={t("settings.appearance.textColor.description")}
        >
          <div
            aria-label={t("settings.appearance.textColor.title")}
            className="settings-text-colors"
            role="group"
          >
            {textColorPalette.map((color, index) => (
              <button
                aria-pressed={textColor === color}
                className="settings-text-color-swatch"
                data-testid={`settings-text-color-${index}`}
                key={color}
                style={{ background: color }}
                title={color}
                type="button"
                onClick={() => onSetTextColor(color)}
              />
            ))}
            <button
              aria-pressed={textColor === undefined}
              className="settings-text-color-default"
              data-testid="settings-text-color-default"
              type="button"
              onClick={() => onSetTextColor(null)}
            >
              {t("settings.appearance.textColor.default")}
            </button>
          </div>
        </SettingsRow>
        <SettingsRow
          title={t("settings.appearance.transparency.title")}
          description={t("settings.appearance.transparency.description")}
        >
          <SettingsSwitch
            checked={enableTransparency}
            label={t("settings.appearance.transparency.label")}
            onChange={onSetEnableTransparency}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title={t("settings.appearance.groupInterface")}>
        <SettingsRow
          title={t("settings.appearance.scale.title")}
          description={t("settings.appearance.scale.description")}
        >
          <div className="settings-scale-control">
            <input
              aria-label={t("settings.appearance.scale.label")}
              className="settings-scale-slider"
              data-testid="settings-scale-slider"
              max={UI_SCALE_MAX_PERCENT}
              min={UI_SCALE_MIN_PERCENT}
              step={5}
              type="range"
              value={uiScalePercent}
              onChange={(event) => onSetUiScalePercent(Number(event.target.value))}
            />
            <span className="settings-scale-value" data-testid="settings-scale-value">
              {uiScalePercent}%
            </span>
            <button
              className="button button--secondary"
              data-testid="settings-scale-reset"
              disabled={uiScalePercent === 100}
              type="button"
              onClick={() => onSetUiScalePercent(100)}
            >
              {t("settings.appearance.scale.reset")}
            </button>
          </div>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
