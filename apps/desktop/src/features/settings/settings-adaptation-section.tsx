import { useCallback, useEffect, useState } from "react";
import type { AdaptationSnapshot } from "../../../contracts/adaptation";
import { useTranslation } from "../../i18n";
import { SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";

/**
 * Settings → Adaptation. The agent saves deterministic lessons ("this command failed, that
 * variant worked") into this project's notes; this page lists what it learned and lets the user
 * forget a single fact or turn learning off. Nothing here needs the workspace to be running.
 */
export function SettingsAdaptationSection({ workspaceId }: { readonly workspaceId: string }) {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<AdaptationSnapshot>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const api = window.piApp;
    if (!api?.readAdaptation) return;
    setFailed(false);
    api.readAdaptation(workspaceId).then(setSnapshot, () => setFailed(true));
  }, [workspaceId]);

  useEffect(load, [load]);

  const apply = (next: Promise<AdaptationSnapshot>) => {
    setBusy(true);
    setFailed(false);
    next.then(
      (value) => {
        setSnapshot(value);
        setBusy(false);
      },
      () => {
        setFailed(true);
        setBusy(false);
      },
    );
  };

  return (
    <SettingsGroup title={t("settings.adaptation.groupTitle")} icon="book">
      <SettingsRow
        title={t("settings.adaptation.enabled.title")}
        description={t("settings.adaptation.enabled.description")}
      >
        <SettingsSwitch
          label={t("settings.adaptation.enabled.title")}
          checked={snapshot?.enabled ?? true}
          disabled={busy || !snapshot}
          onChange={(enabled) => apply(window.piApp!.setAdaptationEnabled(enabled))}
        />
      </SettingsRow>

      <SettingsRow
        title={t("settings.adaptation.noEgress.title")}
        description={t("settings.adaptation.noEgress.description")}
      >
        <SettingsSwitch
          label={t("settings.adaptation.noEgress.title")}
          checked={snapshot?.noEgress ?? false}
          disabled={busy || !snapshot}
          onChange={(enabled) => apply(window.piApp!.setNoEgressEnabled(enabled))}
        />
      </SettingsRow>

      <div className="settings-row settings-row--stacked">
        <div className="settings-row__label">
          <div className="settings-row__title">{t("settings.adaptation.learned.title")}</div>
          <div className="settings-row__description">
            {t("settings.adaptation.learned.description")}
          </div>
        </div>
        <p className="settings-row__description">{t("settings.adaptation.policy")}</p>
        {failed ? (
          <p className="settings-row__description" role="alert">
            {t("settings.adaptation.failed")}
          </p>
        ) : !snapshot ? (
          <p className="settings-row__description">{t("settings.adaptation.loading")}</p>
        ) : snapshot.notes.length === 0 ? (
          <p className="settings-row__description">{t("settings.adaptation.empty")}</p>
        ) : (
          <ul className="adaptation-notes" data-testid="adaptation-notes">
            {snapshot.notes.map((note) => (
              <li className="adaptation-note" key={note.id} data-note-id={note.id}>
                <div className="adaptation-note__text">{note.text}</div>
                <div className="adaptation-note__meta">
                  <span>
                    {note.usage ? (
                      <>
                        {t("settings.adaptation.note.usage", {
                          applied: note.usage.applied,
                          helped: note.usage.helped,
                        })}
                        {" · "}
                      </>
                    ) : null}
                    {t("settings.adaptation.note.meta", {
                      tool: note.toolName ?? "tool",
                      date: note.checkedAt.slice(0, 10),
                    })}
                  </span>
                  <button
                    className="button button--secondary"
                    disabled={busy}
                    type="button"
                    onClick={() => apply(window.piApp!.forgetAdaptationNote(workspaceId, note.id))}
                  >
                    {t("settings.adaptation.forget")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SettingsGroup>
  );
}
