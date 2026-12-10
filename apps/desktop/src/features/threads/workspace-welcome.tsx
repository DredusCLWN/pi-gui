import { PiLogoMark } from "../../ui/icons";

/**
 * A folder is selected but no thread is open: the welcome hero that starts the first thread.
 * It shares the calm entrance, breathing mark and accent wash of the new-thread screen.
 */
export function WorkspaceWelcome({
  workspaceName,
  onNewThread,
}: {
  readonly workspaceName: string;
  readonly onNewThread: () => void;
}) {
  return (
    <section className="canvas canvas--empty canvas--welcome">
      <div className="empty-panel empty-panel--welcome">
        <span className="welcome-mark" aria-hidden="true">
          <PiLogoMark />
        </span>
        <div className="session-header__eyebrow">Workspace</div>
        <h1>{workspaceName}</h1>
        <p>Create a thread for this folder, then jump between sessions from the sidebar.</p>
        <div className="empty-panel__actions">
          <button className="button button--primary" type="button" onClick={onNewThread}>
            New thread
          </button>
        </div>
      </div>
    </section>
  );
}
