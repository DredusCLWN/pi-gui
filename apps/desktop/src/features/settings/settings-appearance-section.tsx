import { UI_SCALE_MAX_PERCENT, UI_SCALE_MIN_PERCENT } from "../../../contracts/desktop-state";
import { useTranslation } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";

interface SettingsAppearanceSectionProps {
  readonly uiScalePercent: number;
  readonly onSetUiScalePercent: (percent: number) => void;
}

/**
 * Interface size applies immediately: the main process zooms every window
 * through Electron's zoom factor, so the slider needs no save or restart.
 */
export function SettingsAppearanceSection({
  uiScalePercent,
  onSetUiScalePercent,
}: SettingsAppearanceSectionProps) {
  const { t } = useTranslation();
  return (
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
  );
}
