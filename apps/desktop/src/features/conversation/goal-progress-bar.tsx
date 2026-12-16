import { useEffect, useRef, useState } from "react";
import { useTranslation } from "../../i18n";
import type { GoalChangedFile, GoalProgress } from "./goal-progress";
import { GoalTaskList } from "./goal-task-list";
import { GoalChangesList } from "./goal-changes-list";

type OpenPanel = "tasks" | "changes" | null;

/**
 * Compact goal status chips above the composer. The tasks chip reports the checked
 * acceptance criteria and opens a floating task list; the changes chip reports captured
 * file changes and opens a floating changed files list. The panels overlay the timeline
 * instead of changing the composer's height, so opening one never shifts the chat.
 */
export function GoalProgressBar({
  progress,
  onOpenChangedFile,
}: {
  readonly progress: GoalProgress;
  readonly onOpenChangedFile?: (file: GoalChangedFile) => void;
}) {
  const { t } = useTranslation();
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { checklist, changes } = progress;
  const hasChecklist = checklist !== undefined;
  const hasChanges = changes !== undefined && changes.files.length > 0;
  const visible = progress.status !== "complete" && (hasChecklist || hasChanges);

  useEffect(() => {
    if (!visible) setOpenPanel(null);
  }, [visible]);

  useEffect(() => {
    if (openPanel === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpenPanel(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenPanel(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openPanel]);

  if (!visible) return null;

  const statusKey =
    progress.status === "active"
      ? "goal.progress.running"
      : progress.status === "paused"
        ? "goal.progress.paused"
        : "goal.progress.blocked";
  const toggle = (panel: Exclude<OpenPanel, null>) =>
    setOpenPanel((current) => (current === panel ? null : panel));

  return (
    <div className="goal-progress" data-testid="goal-progress" ref={containerRef}>
      <div className="goal-progress__chips">
        {checklist ? (
          <button
            type="button"
            className="goal-progress__chip"
            data-testid="goal-tasks-chip"
            aria-expanded={openPanel === "tasks"}
            onClick={() => toggle("tasks")}
          >
            <span
              className="codicon codicon-checklist goal-progress__chip-icon"
              aria-hidden="true"
            />
            <span>
              {t(statusKey, {
                completed: checklist.verified,
                total: checklist.total,
              })}
            </span>
          </button>
        ) : null}
        {hasChanges && changes ? (
          <button
            type="button"
            className="goal-progress__chip"
            data-testid="goal-changes-chip"
            aria-expanded={openPanel === "changes"}
            onClick={() => toggle("changes")}
          >
            <span className="codicon codicon-file goal-progress__chip-icon" aria-hidden="true" />
            <span>{t("goal.progress.files", { count: changes.files.length })}</span>
            <span className="goal-progress__added">+{changes.added}</span>
            <span className="goal-progress__removed">−{changes.removed}</span>
          </button>
        ) : null}
      </div>
      {openPanel === "tasks" && checklist ? (
        <div className="goal-progress__popover" data-testid="goal-popover">
          <GoalTaskList checklist={checklist} />
        </div>
      ) : null}
      {openPanel === "changes" && changes ? (
        <div className="goal-progress__popover" data-testid="goal-popover">
          <GoalChangesList changes={changes} onOpenFile={onOpenChangedFile} />
        </div>
      ) : null}
    </div>
  );
}
