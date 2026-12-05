import { useRef, type ReactNode } from "react";
import { CheckIcon, CloseIcon, CopyIcon } from "./icons";
import { useCopyFeedback } from "./use-copy-feedback";

export function CodeBlock({ children }: { readonly children: ReactNode }) {
  const codeRef = useRef<HTMLPreElement>(null);
  const feedback = useCopyFeedback();
  return (
    <div className="message-code">
      <div className="message-code__toolbar">
        <span role="status" aria-label={feedback.notice} />
        <button
          type="button"
          className="icon-button"
          aria-label="Copy code"
          data-copy-state={feedback.state}
          title={feedback.notice || "Copy code"}
          onClick={() => {
            void feedback.copy(codeRef.current?.textContent ?? "");
          }}
        >
          {feedback.state === "copied" ? (
            <CheckIcon />
          ) : feedback.state === "error" ? (
            <CloseIcon />
          ) : (
            <CopyIcon />
          )}
        </button>
      </div>
      <pre ref={codeRef}>{children}</pre>
    </div>
  );
}
