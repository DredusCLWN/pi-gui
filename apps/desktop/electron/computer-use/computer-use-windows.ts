import { spawn, execFile } from "node:child_process";
import { join } from "node:path";
import type { ComputerTarget } from "./computer-use-controller";
import { ComputerUsePausedError } from "./computer-use-controller";

export interface NativeComputerWindow extends ComputerTarget {
  kind: "paint" | "browser" | "application";
  x: number;
  y: number;
  nativeWidth: number;
  nativeHeight: number;
  geometry: string;
  width?: number;
  height?: number;
  image?: string;
  visual?: string;
  elements?: readonly unknown[];
}

/** A cancellable native request. Cancellation asks the helper to release buttons before exit. */
export function nativeComputerRequest(
  helper: string,
  request: Record<string, unknown>,
  signal?: AbortSignal,
  onCursor?: (point: { x: number; y: number }) => void,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Computer Use stopped."));
      return;
    }
    const child = spawn(helper, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let output = "";
    let stderr = "";
    let settled = false;
    let received = 0;
    let reply: unknown;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => {
      if (!child.stdin.destroyed) child.stdin.write("cancel\n", () => {});
      killTimer ??= setTimeout(() => child.kill(), 1000);
    };
    const timer = setTimeout(abort, 10_000);
    signal?.addEventListener("abort", abort, { once: true });
    const finish = (error?: Error, value?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted)
        reject(new Error(`Computer Use stopped: ${String(signal.reason ?? "cancelled")}`));
      else if (error) reject(error);
      else resolve(value);
    };
    child.stdin.on("error", () => {});
    child.stdout.on("data", (data: Buffer) => {
      received += data.length;
      output += data.toString("utf8");
      if (received > 8_000_000) {
        abort();
        finish(new Error("Paint response exceeded its budget."));
        return;
      }
      let end: number;
      while ((end = output.indexOf("\n")) >= 0) {
        const line = output.slice(0, end).trim();
        output = output.slice(end + 1);
        if (!line) continue;
        try {
          const value: unknown = JSON.parse(line);
          if (value && typeof value === "object" && "cursor" in value) {
            const point = value.cursor;
            if (
              point &&
              typeof point === "object" &&
              "x" in point &&
              "y" in point &&
              typeof point.x === "number" &&
              typeof point.y === "number" &&
              Number.isFinite(point.x) &&
              Number.isFinite(point.y)
            )
              onCursor?.({ x: point.x, y: point.y });
          } else reply = value;
        } catch {
          abort();
          finish(new Error("Invalid Paint response."));
        }
      }
    });
    child.stderr.on("data", (data: Buffer) => {
      stderr = (stderr + data.toString("utf8")).slice(-1000);
    });
    child.on("error", (error) => finish(error));
    child.on("close", () => {
      try {
        if (
          !reply ||
          typeof reply !== "object" ||
          !("ok" in reply) ||
          !("result" in reply) ||
          reply.ok !== true
        ) {
          const error =
            reply && typeof reply === "object" && "error" in reply ? String(reply.error) : stderr;
          finish(
            reply && typeof reply === "object" && "code" in reply && reply.code === "WINDOW_BUSY"
              ? new ComputerUsePausedError(
                  `Computer Use paused: ${error}. Observe after returning to the selected window; do not blindly repeat partially applied input.`,
                )
              : new Error(error || "Native window helper failed."),
          );
          return;
        }
        finish(undefined, reply.result);
      } catch {
        finish(new Error(`Invalid Paint helper response. ${stderr}`));
      }
    });
    child.stdin.write(
      `${JSON.stringify({ ...request, ...(process.versions.electron ? { excludedProcessId: process.pid } : {}) })}\n`,
    );
  });
}

export function parseNativeComputerWindow(value: unknown): NativeComputerWindow {
  if (!value || typeof value !== "object") throw new Error("Invalid Paint window.");
  const v = value as Record<string, unknown>;
  if (
    typeof v.id !== "string" ||
    !/^(paint|browser|application):\d+$/.test(v.id) ||
    (v.kind !== "paint" && v.kind !== "browser" && v.kind !== "application") ||
    !v.id.startsWith(`${v.kind}:`) ||
    typeof v.title !== "string" ||
    typeof v.identity !== "string" ||
    typeof v.geometry !== "string" ||
    ![v.x, v.y, v.nativeWidth, v.nativeHeight].every(
      (n) => typeof n === "number" && Number.isFinite(n),
    )
  )
    throw new Error("Invalid Paint window fields.");
  if (
    v.image !== undefined &&
    (typeof v.image !== "string" ||
      !/^[A-Za-z0-9+/=]+$/.test(v.image) ||
      typeof v.width !== "number" ||
      typeof v.height !== "number")
  )
    throw new Error("Invalid Paint capture.");
  return value as NativeComputerWindow;
}

export function nativeComputerHandle(target: ComputerTarget): string {
  const match = /^(paint|browser|application):(\d+)$/.exec(target.id);
  if (!match || match[1] !== target.kind) throw new Error("Invalid native window identity.");
  return match[2]!;
}

export async function listNativeComputerWindows(
  helper: string,
  query?: string,
  targetId?: string,
): Promise<NativeComputerWindow[]> {
  const result = await nativeComputerRequest(helper, { action: "list", query, targetId });
  if (!Array.isArray(result) || result.length > 32) throw new Error("Invalid Paint window list.");
  return result.map(parseNativeComputerWindow);
}

export async function openPaint(): Promise<void> {
  if (process.platform !== "win32") throw new Error("Paint is available only on Windows.");
  await new Promise<void>((resolve, reject) => {
    const child = execFile(
      join(process.env.SystemRoot ?? "C:/Windows", "System32/mspaint.exe"),
      [],
      { windowsHide: false },
    );
    child.once("spawn", () => resolve());
    child.once("error", reject);
    child.unref();
  });
}
