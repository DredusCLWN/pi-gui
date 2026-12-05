import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import type { BashOperations } from "@earendil-works/pi-coding-agent";

/** Pi's bundled helper owns the restricted token and the lifetime of the process tree. */
export function windowsSandboxOperations(
  helperPath: string | undefined,
  runtimeRoots: readonly string[] = [],
): BashOperations {
  // The helper's per-file hardlink scan and ACL grant run on the first command
  // of a session; subsequent commands for the same workspace skip the scan
  // (inherited ACEs cover files created since, and a sandboxed process cannot
  // open outside files to hard-link them in).
  const grantedRoots = new Set<string>();
  return {
    async exec(command, cwd, options) {
      if (process.platform !== "win32" || !helperPath)
        throw new Error(
          "Pi sandbox is unavailable. Install/build Pi's native sandbox or explicitly request host_access. No command was run.",
        );
      options.signal?.throwIfAborted();
      const root = await realpath(cwd);
      const skipIntegrityScan = grantedRoots.has(root);
      const executable = join(
        process.env.SystemRoot ?? "C:/Windows",
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      );
      return new Promise((resolve, reject) => {
        const child = spawn(helperPath, [], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
        let timedOut = false;
        const timer = setTimeout(
          () => {
            timedOut = true;
            options.onData(Buffer.from("Pi sandbox command timed out.\n"));
            child.kill();
          },
          (options.timeout ?? 300) * 1000,
        );
        const abort = () => {
          child.kill();
        };
        options.signal?.addEventListener("abort", abort, { once: true });
        child.stdout.on("data", (data: Buffer) => options.onData(data));
        child.stderr.on("data", (data: Buffer) => options.onData(data));
        child.stdin.on("error", () => {
          /* Spawn/close reports the actionable error. */
        });
        child.once("error", (error) => {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", abort);
          reject(new Error(`Pi sandbox could not start; no host fallback: ${error.message}`));
        });
        child.once("close", (exitCode) => {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", abort);
          if (options.signal?.aborted)
            reject(new Error("Command aborted; the Pi sandbox process tree was stopped."));
          else {
            // Exit 125 means the sandbox itself failed before granting; the scan
            // must run again on the next command.
            if (exitCode !== 125) grantedRoots.add(root);
            resolve({ exitCode: timedOut ? 124 : exitCode });
          }
        });
        child.stdin.end(
          JSON.stringify({
            root,
            runtimeRoots,
            executable,
            args: ["-NoProfile", "-NonInteractive", "-Command", command],
            timeoutMs: Math.min(1800000, Math.max(1, (options.timeout ?? 300) * 1000)),
            skipIntegrityScan,
          }),
        );
        if (options.signal?.aborted) abort();
      });
    },
  };
}
