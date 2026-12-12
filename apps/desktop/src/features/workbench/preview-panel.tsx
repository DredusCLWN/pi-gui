import { useEffect, useRef, useState } from "react";
import { normalizePreviewUrl } from "../../../contracts/preview-url";
import { BrowserPreviewIcon, TargetIcon } from "../../ui/icons";

interface PreviewWebview extends HTMLElement {
  executeJavaScript<T = unknown>(code: string): Promise<T>;
  getURL(): string;
}

export interface PreviewElement {
  readonly selector: string;
  readonly tag: string;
  readonly text: string;
  readonly url: string;
}

const PICK_SCRIPT = String.raw`(() => new Promise((resolve) => {
  const prior = window.__piPreviewPicker;
  if (prior) prior();
  const highlight = document.createElement('div');
  highlight.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #4c8dff;border-radius:4px;background:rgba(76,141,255,.12)';
  document.documentElement.appendChild(highlight);
  const previousCursor = document.body.style.cursor;
  document.body.style.cursor = 'crosshair';
  const escape = (value) => value.replace(/[^a-zA-Z0-9_-]/g, (char) => '\\' + char);
  const selectorFor = (element) => {
    if (element.id) return '#' + escape(element.id);
    const parts = [];
    let node = element;
    while (node && node.nodeType === 1 && parts.length < 5) {
      let part = node.tagName.toLowerCase();
      if (node.classList && node.classList.length) {
        part += '.' + Array.from(node.classList).slice(0, 2).map(escape).join('.');
      }
      const parent = node.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
        if (siblings.length > 1) part += ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')';
      }
      parts.unshift(part);
      if (node.id) break;
      node = parent;
    }
    return parts.join(' > ');
  };
  const cleanup = () => {
    highlight.remove();
    document.body.style.cursor = previousCursor;
    document.removeEventListener('mousemove', move, true);
    document.removeEventListener('click', click, true);
    document.removeEventListener('keydown', key, true);
    if (window.__piPreviewPicker === cancel) delete window.__piPreviewPicker;
  };
  const cancel = () => { cleanup(); resolve(null); };
  const move = (event) => {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    highlight.style.left = rect.left + 'px';
    highlight.style.top = rect.top + 'px';
    highlight.style.width = rect.width + 'px';
    highlight.style.height = rect.height + 'px';
  };
  const click = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.target instanceof Element
      ? event.target
      : document.elementFromPoint(event.clientX, event.clientY);
    cleanup();
    resolve(target
      ? {
          selector: selectorFor(target),
          tag: target.tagName.toLowerCase(),
          text: (target.innerText || target.textContent || '').trim().slice(0, 300),
        }
      : null);
  };
  const key = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    }
  };
  document.addEventListener('mousemove', move, true);
  document.addEventListener('click', click, true);
  document.addEventListener('keydown', key, true);
  window.__piPreviewPicker = cancel;
}))()`;

/**
 * A localhost-only preview. Navigation is validated again in the main process; this panel
 * blocks a remote URL before it ever reaches the guest. Element picking sends the selector
 * and visible text to the agent instead of requiring a screenshot annotation.
 */
export function PreviewPanel({
  onPickElement,
}: {
  readonly onPickElement?: (element: PreviewElement) => void;
}) {
  const [draftUrl, setDraftUrl] = useState("");
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const [picking, setPicking] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const webviewRef = useRef<PreviewWebview | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const webview = document.createElement("webview") as PreviewWebview;
    webview.setAttribute("partition", "pi-preview");
    webview.setAttribute("webpreferences", "contextIsolation=yes,sandbox=yes,nodeIntegration=no");
    webview.className = "preview-panel__webview";
    stage.appendChild(webview);
    webviewRef.current = webview;

    const navigate = (event: Event) => {
      const url = (event as Event & { url?: unknown }).url;
      if (typeof url !== "string") return;
      setDraftUrl(url);
      setLoadedUrl(url);
      setError(undefined);
    };
    const fail = (event: Event) => {
      const detail = event as Event & { errorDescription?: string; validatedURL?: string };
      if (!detail.errorDescription || detail.errorDescription === "ERR_ABORTED") return;
      setError(`Could not load ${detail.validatedURL ?? "the page"}: ${detail.errorDescription}`);
    };
    webview.addEventListener("did-navigate", navigate);
    webview.addEventListener("did-navigate-in-page", navigate);
    webview.addEventListener("did-fail-load", fail);
    return () => {
      webview.remove();
      webviewRef.current = null;
    };
  }, []);

  const go = () => {
    const url = normalizePreviewUrl(draftUrl);
    if (!url) {
      setError("Preview allows only http(s) URLs on localhost, 127.0.0.1 or [::1].");
      return;
    }
    setError(undefined);
    setLoadedUrl(url);
    setDraftUrl(url);
    webviewRef.current?.setAttribute("src", url);
  };

  const pick = async () => {
    const webview = webviewRef.current;
    if (!webview || !loadedUrl) return;
    setPicking(true);
    setError(undefined);
    try {
      const picked = await webview.executeJavaScript<Omit<PreviewElement, "url"> | null>(
        PICK_SCRIPT,
      );
      if (picked) onPickElement?.({ ...picked, url: webview.getURL() || loadedUrl });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="preview-panel" data-testid="preview-panel">
      <form
        className="preview-panel__bar"
        onSubmit={(event) => {
          event.preventDefault();
          go();
        }}
      >
        <input
          aria-label="Preview URL"
          className="preview-panel__url"
          data-testid="preview-url"
          placeholder="http://localhost:3000"
          spellCheck={false}
          value={draftUrl}
          onChange={(event) => setDraftUrl(event.target.value)}
        />
        <button className="button" data-testid="preview-go" type="submit">
          Go
        </button>
        <button
          className="button"
          data-testid="preview-pick"
          disabled={!loadedUrl || picking || !onPickElement}
          type="button"
          onClick={() => {
            pick().catch((cause: unknown) =>
              setError(cause instanceof Error ? cause.message : String(cause)),
            );
          }}
        >
          <TargetIcon />
          {picking ? "Pick an element…" : "Pick element"}
        </button>
      </form>
      {error ? (
        <p className="preview-panel__error" data-testid="preview-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="preview-panel__stage" ref={stageRef}>
        {loadedUrl ? null : (
          <div className="preview-panel__empty">
            <BrowserPreviewIcon />
            <p>Enter a localhost URL to preview it here.</p>
          </div>
        )}
      </div>
    </div>
  );
}
