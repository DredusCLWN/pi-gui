import { useEffect, useState } from "react";
import type { McpServersSnapshot } from "../../../contracts/ipc";
import { useTranslation } from "../../i18n";

/** Configuration comes from the existing safe bridge; never infer a live connection from it. */
export function McpStatus({ workspaceId }: { readonly workspaceId?: string }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<{ workspaceId: string; snapshot: McpServersSnapshot }>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => window.piApp?.onWindowFocused(() => setRevision((value) => value + 1)), []);
  useEffect(() => {
    setFailed(false);
    const api = window.piApp;
    if (!api || !workspaceId) return;
    let active = true;
    api.listMcpServers(workspaceId).then(
      (snapshot) => {
        if (active) setLoaded({ workspaceId, snapshot });
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [workspaceId, revision]);
  const snapshot = loaded && loaded.workspaceId === workspaceId ? loaded.snapshot : undefined;
  const localOnly = window.piApp?.localOnly === true;
  const enabled = localOnly
    ? 0
    : (snapshot?.servers.filter((server) => server.enabled).length ?? 0);
  return (
    <details
      className="mcp-status"
      data-testid="mcp-status"
      onToggle={(event) => {
        if (event.currentTarget.open) setRevision((value) => value + 1);
      }}
    >
      <summary className="composer__secondary-action" aria-label={t("mcp.status.title")}>
        MCP <span className="mcp-status__count">{enabled}</span>
      </summary>
      <div className="mcp-status__panel">
        <strong>{t("mcp.status.title")}</strong>
        {failed ? (
          <p role="alert">{t("mcp.status.failed")}</p>
        ) : !snapshot ? (
          <p>{t("mcp.status.loading")}</p>
        ) : (
          <>
            {snapshot.servers.length === 0 ? (
              <p>{t("mcp.status.empty")}</p>
            ) : (
              <ul>
                {snapshot.servers.map((server) => (
                  <li key={`${server.scope}:${server.name}`}>
                    <span
                      className={`mcp-status__dot${server.enabled && !localOnly ? " mcp-status__dot--enabled" : ""}`}
                      aria-hidden="true"
                    />
                    <span className="mcp-status__name">{server.name}</span>
                    <span>
                      {t(
                        server.enabled
                          ? localOnly
                            ? "mcp.status.notLoaded"
                            : "mcp.status.enabled"
                          : "mcp.status.disabled",
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p>{t(localOnly ? "mcp.status.localOnly" : "mcp.status.hint")}</p>
            {snapshot.errors.length > 0 && <p role="alert">{t("mcp.status.configError")}</p>}
          </>
        )}
      </div>
    </details>
  );
}
