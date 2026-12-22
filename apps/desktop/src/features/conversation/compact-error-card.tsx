import { useState } from "react";
import { useTranslation } from "../../i18n";
import { StatusIcon } from "../../ui/icons";
import { describeComposerError, shortErrorText } from "./composer-error";

interface CompactErrorCardProps {
  readonly message: string;
  readonly detail?: string;
  readonly metadata?: string;
  readonly className?: string;
  readonly testId?: string;
  readonly toggleTestId?: string;
  readonly legacyComposer?: boolean;
}

/** One-row error summary; raw provider/helper details stay behind the toggle. */
export function CompactErrorCard({
  message,
  detail,
  metadata,
  className,
  testId,
  toggleTestId,
  legacyComposer = false,
}: CompactErrorCardProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const described = describeComposerError(message);
  const legacy = (name: string) => (legacyComposer ? ` composer__error-${name}` : "");
  return (
    <div
      className={`compact-error-card${className ? ` ${className}` : ""}`}
      data-testid={testId}
      role="alert"
    >
      <span className={`compact-error-card__icon${legacy("icon")}`}>
        <StatusIcon />
      </span>
      <div className={`compact-error-card__text${legacy("text")}`}>
        <span className={`compact-error-card__title${legacy("title")}`}>
          {described ? described.title : shortErrorText(message)}
        </span>
        {described ? (
          <span className={`compact-error-card__advice${legacy("advice")}`}>
            {described.advice}
          </span>
        ) : null}
        {expanded ? (
          <span className={`compact-error-card__details${legacy("details")}`}>
            {message}
            {detail ? <span className="compact-error-card__detail-code">{detail}</span> : null}
            {metadata ? <span className="compact-error-card__meta">{metadata}</span> : null}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        className={`compact-error-card__toggle${legacy("toggle")}`}
        data-testid={toggleTestId}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? t("shell.composer.error.hideDetails") : t("shell.composer.error.details")}
      </button>
    </div>
  );
}
