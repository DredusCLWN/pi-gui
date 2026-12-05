import type { ReactNode } from "react";

/**
 * One status vocabulary for the whole app: a colored dot plus a label.
 * Tones map to the shared `--status-*` color tokens (styles/tokens.css) so the
 * timeline, the sidebar and the composer all speak the same status language.
 */
export type StatusTone = "neutral" | "running" | "success" | "warning" | "error";

export function StatusPill({
  tone,
  pulse = false,
  testId,
  children,
}: {
  readonly tone: StatusTone;
  /** Animate the dot: reserved for states that are actively happening. */
  readonly pulse?: boolean;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  const className = [
    "status-pill",
    `status-pill--${tone}`,
    pulse ? "status-pill--pulse" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={className} data-testid={testId}>
      <span className="status-pill__dot" aria-hidden="true" />
      <span className="status-pill__label">{children}</span>
    </span>
  );
}