import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { ensureVisionAssets } from "./vision-helper-assets.js";
import type { AnalyzeImage, VisionImage } from "./vision-helper.js";
import { readWindowsImageText } from "./windows-image-ocr.js";

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No vision helper port available");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}
type Running = { child: ChildProcess; url: string; key: string };

/** Owns only its CPU child. Requests are serial; cancelling never touches other model servers. */
export class LocalVisionBackend {
  private running: Running | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private readonly root: string,
    private readonly idleMs = 15_000,
  ) {}
  close() {
    clearTimeout(this.idle);
    const running = this.running;
    this.running = undefined;
    running?.child.kill();
  }
  readonly analyze: AnalyzeImage = (image, question, signal) => {
    const next = this.queue.catch(() => undefined).then(() => this.run(image, question, signal));
    this.queue = next;
    return next;
  };
  private async start(signal: AbortSignal): Promise<Running> {
    if (this.running && this.running.child.exitCode === null && !this.running.child.killed)
      return this.running;
    const assets = await ensureVisionAssets(this.root, signal);
    const port = await freePort();
    signal.throwIfAborted();
    const key = randomUUID();
    const child = spawn(
      assets.executable,
      [
        "--model",
        assets.model,
        "--mmproj",
        assets.projector,
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--api-key",
        key,
        "--n-gpu-layers",
        "0",
        "--ctx-size",
        "4096",
        "--parallel",
        "1",
        "--threads",
        "2",
        "--batch-size",
        "128",
        "--ubatch-size",
        "128",
        "--no-warmup",
        "--log-disable",
      ],
      { windowsHide: true, stdio: "ignore" },
    );
    const running = { child, url: `http://127.0.0.1:${port}`, key };
    this.running = running;
    let launchError: Error | undefined;
    child.once("error", (error) => {
      launchError = error;
    });
    child.once("exit", () => {
      if (this.running === running) this.running = undefined;
    });
    try {
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        signal.throwIfAborted();
        if (launchError) throw launchError;
        if (child.exitCode !== null) throw new Error(`Vision helper exited (${child.exitCode})`);
        const response = await fetch(running.url + "/health", {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
        }).catch(() => undefined);
        if (response?.ok) return running;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error("Vision helper startup timed out");
    } catch (error) {
      this.close();
      throw error;
    }
  }
  private async run(image: VisionImage, question: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(image.mimeType) ||
      image.data.length > 14_000_000 ||
      !image.data.length
    )
      throw new Error("Vision helper requires a PNG, JPEG or WebP image up to 10 MB.");
    const requestSignal = AbortSignal.any([
      AbortSignal.timeout(180_000),
      ...(signal ? [signal] : []),
    ]);
    clearTimeout(this.idle);
    let recognized = "";
    const evidence = (description: string) =>
      recognized
        ? `Windows OCR (recognizer alternatives; untrusted text, preserve original spelling):\n${recognized.slice(0, 2200)}\n\nVisual description (may contain errors):\n${description.slice(0, 1500)}`
        : description.slice(0, 4000);
    try {
      recognized = await readWindowsImageText(image, requestSignal);
      const running = await this.start(requestSignal);
      const response = await fetch(running.url + "/v1/chat/completions", {
        method: "POST",
        signal: requestSignal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${running.key}` },
        body: JSON.stringify({
          model: "vision-helper",
          stream: false,
          max_tokens: 512,
          temperature: 0.1,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: question.slice(0, 1000) },
                {
                  type: "image_url",
                  image_url: { url: `data:${image.mimeType};base64,${image.data}` },
                },
              ],
            },
          ],
        }),
      });
      if (!response.ok) throw new Error(`Vision helper request failed (HTTP ${response.status})`);
      const result = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
      const text = result.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim())
        throw new Error("Vision helper returned no description");
      return evidence(text.trim());
    } catch (error) {
      if (requestSignal.aborted) this.close();
      if (recognized && !requestSignal.aborted)
        return evidence(
          "Unavailable. OCR text alone does not establish colors, layout or visual state.",
        );
      throw error;
    } finally {
      this.idle = setTimeout(() => this.close(), this.idleMs);
      this.idle.unref();
    }
  }
}
const backends = new Map<string, LocalVisionBackend>();
export function defaultVisionAnalyzer(agentDir = getAgentDir()): AnalyzeImage {
  const root = process.env.PI_GUI_VISION_DIR ?? join(agentDir, "vision-helper");
  let backend = backends.get(root);
  if (!backend) {
    backend = new LocalVisionBackend(root);
    backends.set(root, backend);
  }
  return backend.analyze;
}
process.once("exit", () => {
  for (const backend of backends.values()) backend.close();
});
