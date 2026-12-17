import type { CSSProperties } from "react";

const SKELETON_WIDTHS = ["100%", "86%", "72%", "92%", "64%", "80%"] as const;

export function LoadingSkeleton({
  className,
  label,
  lines = 3,
  testId,
}: {
  readonly className?: string;
  readonly label: string;
  readonly lines?: number;
  readonly testId?: string;
}) {
  return (
    <div
      aria-label={label}
      className={`loading-skeleton${className ? ` ${className}` : ""}`}
      data-testid={testId}
      role="status"
    >
      <span className="loading-skeleton__label">{label}</span>
      <span aria-hidden="true" className="loading-skeleton__lines">
        {Array.from({ length: lines }, (_, index) => (
          <span
            className="loading-skeleton__line"
            key={index}
            style={
              {
                "--skeleton-width": SKELETON_WIDTHS[index % SKELETON_WIDTHS.length],
              } as CSSProperties
            }
          />
        ))}
      </span>
    </div>
  );
}
