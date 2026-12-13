import { useRef } from "react";
import type { MicroSkillStatus } from "@pi-gui/session-driver";
import { useTranslation } from "../../i18n";

/**
 * Transient self-learning row above the composer. The driver reports a real event: notes were
 * injected into this turn ("applying") or a lesson/recipe was just written ("recording"). The
 * row stays mounted so hiding it fades instead of jumping; the label cross-fades on phase change.
 */
export function MicroSkillStatusRow({ activity }: { readonly activity?: MicroSkillStatus }) {
  const { t } = useTranslation();
  const last = useRef<MicroSkillStatus | undefined>(activity);
  if (activity) last.current = activity;
  const shown = activity ?? last.current;
  const visible = Boolean(activity);

  return (
    <div
      className="micro-skill-status"
      data-testid="micro-skill-status"
      data-visible={visible}
      data-phase={shown?.phase}
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
    >
      <span className="micro-skill-status__icon" aria-hidden="true">
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
        >
          <path
            d="M2.5 3.2c1.6-.5 3.4-.4 5.5.7v9.1c-2.1-1.1-3.9-1.2-5.5-.7V3.2Z"
            strokeLinejoin="round"
          />
          <path
            d="M13.5 3.2c-1.6-.5-3.4-.4-5.5.7v9.1c2.1-1.1 3.9-1.2 5.5-.7V3.2Z"
            strokeLinejoin="round"
          />
          <path d="M8 3.9v9.1" strokeLinecap="round" />
        </svg>
      </span>
      <span className="micro-skill-status__text">
        {shown ? (
          <span key={shown.phase} className="micro-skill-status__label">
            {t(shown.phase === "recording" ? "microSkill.recording" : "microSkill.applying")}
          </span>
        ) : null}
        {shown?.note ? <span className="micro-skill-status__note">{shown.note}</span> : null}
      </span>
    </div>
  );
}
