import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { AgentPermissionMode, DesktopAppState } from "../../../contracts/desktop-state";
import type { PiDesktopApi } from "../../../contracts/ipc";
import { updateSnapshot } from "../../app/desktop-app-state";
import { useI18n } from "../../i18n";
import { CheckIcon } from "../../ui/icons";

const FULL_ACCESS_ACKNOWLEDGED = "pi-gui.full-access-acknowledged";

function fullAccessAcknowledged(): boolean {
  try {
    return window.localStorage.getItem(FULL_ACCESS_ACKNOWLEDGED) === "1";
  } catch {
    return false;
  }
}

function acknowledgeFullAccess(): void {
  try {
    window.localStorage.setItem(FULL_ACCESS_ACKNOWLEDGED, "1");
  } catch {
    // A blocked storage API only means the warning shows again next time.
  }
}

export function useAgentPermissionControl(
  api: PiDesktopApi | null | undefined,
  snapshot: DesktopAppState | null,
  setSnapshot: Dispatch<SetStateAction<DesktopAppState | null>>,
) {
  const onChange = useCallback(
    (mode: AgentPermissionMode) => {
      if (api)
        void updateSnapshot(setSnapshot, () => api.setAgentPermissionMode(mode)).catch(
          (error: unknown) => console.error("[permissions]", error),
        );
    },
    [api, setSnapshot],
  );
  const running =
    snapshot?.workspaces
      .find((workspace) => workspace.id === snapshot.selectedWorkspaceId)
      ?.sessions.find((session) => session.id === snapshot.selectedSessionId)?.status === "running";
  return (folder: string, below = false) =>
    snapshot ? (
      <AgentPermissionSelector
        mode={snapshot.agentPermissionMode}
        folder={folder}
        below={below}
        disabled={!below && running}
        onChange={onChange}
      />
    ) : null;
}

export function AgentPermissionSelector({
  mode,
  folder,
  disabled = false,
  below = false,
  onChange,
}: {
  readonly mode: AgentPermissionMode;
  readonly folder: string;
  readonly disabled?: boolean;
  readonly below?: boolean;
  readonly onChange: (mode: AgentPermissionMode) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const options = [
    { value: "ask", label: t("permissions.ask"), description: t("permissions.askDescription") },
    { value: "auto", label: t("permissions.auto"), description: t("permissions.autoDescription") },
    { value: "full", label: t("permissions.full"), description: t("permissions.fullDescription") },
  ] as const;
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    anchor.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  return (
    <span className="model-selector__anchor permission-selector" ref={anchor}>
      <button
        ref={button}
        className={`model-selector__badge${mode === "full" ? " permission-selector--full" : ""}`}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("permissions.label")}
        data-testid="agent-permission-selector"
        onClick={() => setOpen(!open)}
      >
        {options.find((option) => option.value === mode)?.label}
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={t("permissions.label")}
          className={`model-selector__dropdown permission-selector__menu${below ? " model-selector__dropdown--below" : ""}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              button.current?.focus();
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
              );
              const current = items.indexOf(document.activeElement as HTMLButtonElement);
              items[
                (current + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length
              ]?.focus();
            }
          }}
        >
          <div className="model-selector__group-title">{t("permissions.label")}</div>
          {options.map((option) => (
            <button
              key={option.value}
              role="menuitemradio"
              aria-checked={mode === option.value}
              type="button"
              className={`model-selector__item permission-selector__option${mode === option.value ? " model-selector__item--active" : ""}`}
              onClick={() => {
                if (option.value === "full" && mode !== "full" && !fullAccessAcknowledged()) {
                  if (!window.confirm(t("permissions.fullConfirm"))) {
                    setOpen(false);
                    button.current?.focus();
                    return;
                  }
                  acknowledgeFullAccess();
                }
                onChange(option.value);
                setOpen(false);
                button.current?.focus();
              }}
            >
              <span>
                <span className="model-selector__item-label">{option.label}</span>
                <span className="permission-selector__description">{option.description}</span>
              </span>
              {mode === option.value ? <CheckIcon /> : null}
            </button>
          ))}
          <p className="permission-selector__scope">
            {t("permissions.folder")}: {folder || t("permissions.chooseFolder")}
            <br />
            {t("permissions.network")}
          </p>
        </div>
      ) : null}
    </span>
  );
}
