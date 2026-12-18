import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { workspaceMediaUrl, workspaceVideoMimeType } from "../../contracts/workspace-media";
import { workspaceMediaResponse } from "../../electron/platform/files/workspace-media";

async function withWorkspace(run: (workspacePath: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "pi-gui-workspace-media-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("serves workspace media with MIME type and byte ranges", async () => {
  await withWorkspace(async (workspacePath) => {
    await writeFile(join(workspacePath, "clip.mp4"), "0123456789", "utf8");
    const url = workspaceMediaUrl("workspace-one", "clip.mp4");
    expect(url).toBe("pi-gui-media://media/workspace-one/clip.mp4");
    expect(workspaceVideoMimeType("clip.mp4")).toBe("video/mp4");
    const getWorkspacePath = (workspaceId: string) =>
      workspaceId === "workspace-one" ? workspacePath : undefined;

    const full = await workspaceMediaResponse(
      { url, method: "GET", headers: new Headers() } as Request,
      getWorkspacePath,
    );
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("video/mp4");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-length")).toBe("10");
    expect(await full.text()).toBe("0123456789");

    const range = await workspaceMediaResponse(
      { url, method: "GET", headers: new Headers({ range: "bytes=2-5" }) } as Request,
      getWorkspacePath,
    );
    expect(range.status).toBe(206);
    expect(range.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(range.headers.get("content-length")).toBe("4");
    expect(await range.text()).toBe("2345");

    const suffix = await workspaceMediaResponse(
      { url, method: "GET", headers: new Headers({ range: "bytes=-3" }) } as Request,
      getWorkspacePath,
    );
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("content-range")).toBe("bytes 7-9/10");
    expect(await suffix.text()).toBe("789");

    const head = await workspaceMediaResponse(
      { url, method: "HEAD", headers: new Headers() } as Request,
      getWorkspacePath,
    );
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("10");
  });
});

test("rejects invalid ranges, unsupported types, escapes and unknown workspaces", async () => {
  await withWorkspace(async (workspacePath) => {
    await writeFile(join(workspacePath, "clip.webm"), "0123456789", "utf8");
    await writeFile(join(workspacePath, "notes.txt"), "hello", "utf8");
    const getWorkspacePath = () => workspacePath;
    const request = (url: string, range?: string) =>
      ({
        url,
        method: "GET",
        headers: new Headers(range ? { range } : {}),
      }) as Request;

    const invalid = await workspaceMediaResponse(
      request(workspaceMediaUrl("ws", "clip.webm"), "bytes=50-60"),
      getWorkspacePath,
    );
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("content-range")).toBe("bytes */10");

    const unsupported = await workspaceMediaResponse(
      request(workspaceMediaUrl("ws", "notes.txt")),
      getWorkspacePath,
    );
    expect(unsupported.status).toBe(415);

    const escaped = await workspaceMediaResponse(
      request("pi-gui-media://media/ws/..%2Fsecret.mp4"),
      getWorkspacePath,
    );
    expect(escaped.status).toBe(404);

    const unknown = await workspaceMediaResponse(
      request(workspaceMediaUrl("other", "clip.webm")),
      () => undefined,
    );
    expect(unknown.status).toBe(404);
  });
});
