import { FileIcon } from "../../ui/icons";
import type { MessageReference } from "./markdown-references";
import type { WorkspaceFileLine } from "./workspace-file-line";

function referenceLabel(reference: MessageReference): string {
  if (reference.kind === "link") return reference.label;
  if (reference.kind === "image") return reference.path;
  const range =
    reference.line === undefined
      ? ""
      : reference.endLine !== undefined && reference.endLine !== reference.line
        ? `:${reference.line}-${reference.endLine}`
        : `:${reference.line}`;
  return `${reference.path}${range}`;
}

/** Compact source/reference chips under an assistant reply; file chips open in the Files panel. */
export function MessageReferences({
  references,
  onOpenWorkspaceFileLine,
}: {
  readonly references: readonly MessageReference[];
  readonly onOpenWorkspaceFileLine?: (target: WorkspaceFileLine) => void;
}) {
  if (references.length === 0) return null;
  return (
    <nav aria-label="References" className="message-references" data-testid="message-references">
      <span className="message-references__title">References</span>
      <div className="message-references__list">
        {references.map((reference) => {
          const label = referenceLabel(reference);
          if (reference.kind === "link") {
            return (
              <button
                aria-label={`Reference: ${label}`}
                className="message-reference"
                data-reference-kind="link"
                data-reference-url={reference.url}
                data-testid="message-reference"
                key={`link:${reference.url}`}
                title={reference.url}
                type="button"
                onClick={() => {
                  void (window.piApp?.openExternal?.(reference.url) ?? Promise.resolve()).catch(
                    () => undefined,
                  );
                }}
              >
                <span aria-hidden="true" className="message-reference__glyph">
                  ↗
                </span>
                <span className="message-reference__label">{label}</span>
              </button>
            );
          }
          const target: WorkspaceFileLine =
            reference.kind === "file" && reference.line !== undefined
              ? { path: reference.path, line: reference.line, endLine: reference.endLine }
              : { path: reference.path };
          return (
            <button
              aria-label={`Reference: ${label}`}
              className="message-reference"
              data-reference-kind={reference.kind}
              data-reference-path={reference.path}
              data-testid="message-reference"
              disabled={!onOpenWorkspaceFileLine}
              key={`${reference.kind}:${reference.path}:${reference.kind === "file" ? (reference.line ?? "") : ""}`}
              title={
                reference.kind === "image" ? reference.label : (reference.label ?? reference.path)
              }
              type="button"
              onClick={() => onOpenWorkspaceFileLine?.(target)}
            >
              <span aria-hidden="true" className="message-reference__glyph">
                <FileIcon />
              </span>
              <span className="message-reference__label">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
