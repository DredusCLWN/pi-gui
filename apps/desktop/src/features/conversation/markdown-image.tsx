import { useEffect, useRef, useState } from "react";
import type { WorkspaceImagePreview } from "../../../contracts/ipc";
import { ImageViewer } from "./image-attachment-thumb";
import { parseWorkspaceImagePath } from "./markdown-media";

const CACHE_TTL_MS = 3_000;
const CACHE_LIMIT = 24;
const imageCache = new Map<
  string,
  { readonly at: number; readonly promise: Promise<WorkspaceImagePreview> }
>();

function loadWorkspaceImage(workspaceId: string, filePath: string): Promise<WorkspaceImagePreview> {
  const api = window.piApp;
  if (!api?.readWorkspaceImage) {
    return Promise.reject(new Error("Workspace images are unavailable."));
  }
  const key = `${workspaceId}\u0000${filePath}`;
  const now = Date.now();
  const cached = imageCache.get(key);
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.promise;
  if (cached) imageCache.delete(key);
  const promise = api.readWorkspaceImage(workspaceId, filePath).catch((error: unknown) => {
    imageCache.delete(key);
    throw error;
  });
  imageCache.set(key, { at: now, promise });
  if (imageCache.size > CACHE_LIMIT) {
    const oldest = imageCache.keys().next().value;
    if (oldest !== undefined) imageCache.delete(oldest);
  }
  return promise;
}

type ImageState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly preview: WorkspaceImagePreview }
  | { readonly status: "error"; readonly message: string };

/**
 * Inline image from a markdown reply. Only workspace files are loaded, through the host's
 * contained readWorkspaceImage IPC; clicking the image opens the app's full-size viewer.
 */
export function MarkdownImage({
  src,
  alt = "",
  title,
  workspaceId,
  workspacePath,
}: {
  readonly src: string;
  readonly alt?: string;
  readonly title?: string;
  readonly workspaceId?: string;
  readonly workspacePath?: string;
}) {
  const imagePath = parseWorkspaceImagePath(src, workspacePath ?? null);
  const [state, setState] = useState<ImageState>({ status: "loading" });
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!imagePath || !workspaceId) {
      setState({
        status: "error",
        message: imagePath
          ? "No workspace is selected."
          : "Only images inside this workspace load in chat.",
      });
      return undefined;
    }
    let cancelled = false;
    setState({ status: "loading" });
    void loadWorkspaceImage(workspaceId, imagePath).then(
      (preview) => {
        if (!cancelled) setState({ status: "ready", preview });
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [imagePath, workspaceId]);

  if (!imagePath) {
    return (
      <span
        className="message__image-blocked"
        data-testid="markdown-image-blocked"
        role="status"
        title={src}
      >
        {alt.trim()
          ? `${alt.trim()} — only workspace images are shown`
          : "Only workspace images are shown"}
      </span>
    );
  }
  if (state.status === "loading") {
    return (
      <span className="message__image-loading" data-testid="markdown-image-loading" role="status">
        Loading image{alt.trim() ? `: ${alt.trim()}` : "…"}
      </span>
    );
  }
  if (state.status === "error") {
    return (
      <span
        className="message__image-unavailable"
        data-testid="markdown-image-unavailable"
        role="status"
        title={state.message}
      >
        {alt.trim() ? `${alt.trim()} — image unavailable` : "Image unavailable"}: {imagePath}
      </span>
    );
  }

  const name = title?.trim() || alt.trim() || imagePath.split("/").at(-1) || "Image";
  return (
    <figure className="message__image" data-testid="markdown-image-figure">
      <button
        aria-label={`View image: ${name}`}
        className="message__image-button"
        data-image-path={imagePath}
        data-testid="markdown-image"
        ref={triggerRef}
        title={title || `Open ${name}`}
        type="button"
        onClick={() => setOpen(true)}
      >
        <img alt={alt} src={state.preview.dataUrl} />
      </button>
      {title || alt ? <figcaption>{title || alt}</figcaption> : null}
      {open ? (
        <ImageViewer
          name={name}
          src={state.preview.dataUrl}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      ) : null}
    </figure>
  );
}
