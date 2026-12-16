import { access, readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { isAbsolute, join, relative, resolve } from "node:path";
import { repairJsonStringFields } from "./argument-repair.js";
import { approveLocalCommand } from "./local-operation-safety.js";
import type { AgentPermissionPolicy } from "./agent-permissions.js";
import {
  cachedVerificationMessage,
  truncateCachedOutput,
  VerificationCheckCache,
} from "./verification-check-cache.js";
import { workspaceSourceFingerprint } from "./workspace-source-fingerprint.js";
import {
  createBashTool,
  createPowerShellTool,
  createLocalPowerShellOperations,
  createLocalBashOperations,
  type ExtensionFactory,
} from "@earendil-works/pi-coding-agent";

const checks = ["build", "test", "typecheck", "lint"] as const;
type Check = (typeof checks)[number];

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** Ties checklist evidence to the exact check output, not just a tool-call ID. */
function verificationDigest(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export async function planProjectCheck(root: string, check: Check): Promise<string> {
  if (!checks.includes(check)) throw new Error("Unknown project check.");
  if (await exists(join(root, "package.json"))) {
    const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
      packageManager?: string;
      scripts?: Record<string, unknown>;
    };
    if (typeof manifest.scripts?.[check] !== "string" || !manifest.scripts[check].trim())
      throw new Error(
        `${check} is not declared in package.json. Choose another check or run a specific verification command with bash.`,
      );
    const declaredManager = /^(npm|pnpm|yarn|bun)@/.exec(manifest.packageManager ?? "")?.[1];
    const manager =
      declaredManager ??
      ((await exists(join(root, "pnpm-lock.yaml")))
        ? "pnpm"
        : (await exists(join(root, "yarn.lock")))
          ? "yarn"
          : (await exists(join(root, "bun.lock"))) || (await exists(join(root, "bun.lockb")))
            ? "bun"
            : "npm");
    return `${manager} run ${check}`;
  }
  if (await exists(join(root, "Cargo.toml")))
    return `cargo ${check === "typecheck" ? "check" : check === "lint" ? "clippy" : check}`;
  throw new Error(
    "No supported check manifest at workspace root. Use bash for this project's verification command.",
  );
}

export async function verifyProjectFiles(
  root: string,
  files: readonly { path: string; contains?: string }[],
  signal?: AbortSignal,
  extraRoots: readonly string[] = [],
): Promise<string[]> {
  if (!Array.isArray(files) || files.length < 1 || files.length > 16)
    throw new Error("Provide 1–16 files.");
  const base = await realpath(root);
  // A session can verify a project that lives in another open folder (session 01a25608:
  // workspace on D:, Unity project on G:). Registered folders are explicit authority.
  const roots = [base];
  for (const extra of extraRoots) {
    if (!extra) continue;
    try {
      const resolved = await realpath(extra);
      if (!roots.includes(resolved)) roots.push(resolved);
    } catch {
      // An unregistered or removed folder is not authority.
    }
  }
  const inside = (target: string) =>
    roots.some((allowed) => {
      const rel = relative(allowed, target);
      return rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\") && !isAbsolute(rel);
    });
  const verified: string[] = [];
  for (const file of files as readonly { path: string; contains?: string }[]) {
    signal?.throwIfAborted();
    if (!file || typeof file.path !== "string" || !file.path.trim() || file.path.length > 512)
      throw new Error("Each file needs a workspace-relative or allowed absolute path.");
    const path = isAbsolute(file.path) ? resolve(file.path) : resolve(base, file.path);
    if (!inside(path))
      throw new Error(
        `File must stay inside an open workspace. Allowed folders: ${roots.join(", ")}. Use a relative path or an absolute path inside one of them.`,
      );
    if (!inside(await realpath(path))) throw new Error("File symlink leaves the allowed folders.");
    const info = await stat(path);
    if (!info.isFile() || info.size === 0)
      throw new Error(`${file.path} is missing, empty or not a regular file.`);
    if (file.contains !== undefined) {
      if (typeof file.contains !== "string" || !file.contains || file.contains.length > 200)
        throw new Error("contains must be 1–200 characters.");
      if (info.size > 1024 * 1024)
        throw new Error("Text assertions are limited to 1 MiB; use grep for larger files.");
      const content = await readFile(path, { encoding: "utf8", signal });
      if (!content.includes(file.contains))
        throw new Error(`${file.path} does not contain the expected text.`);
    }
    verified.push(file.path);
  }
  return verified;
}

export function projectVerificationExtension(
  root: string,
  policy?: AgentPermissionPolicy,
  extraRoots?: () => Promise<readonly string[]>,
): ExtensionFactory {
  return (pi) => {
    const verificationCache = new VerificationCheckCache();
    if (typeof pi.on === "function") {
      pi.on("before_agent_start", (event) => {
        if (event.messageType === "custom") return;
        verificationCache.clear();
      });
    }
    pi.registerTool({
      name: "project_verify",
      label: "Project verification",
      exposure: "deferred",
      defaultActive: false,
      description:
        'Run a declared Node/Rust build, test, typecheck or lint, or assert nonempty files. Real checks; no model judge. File paths may be absolute when they point inside an open workspace, so a project in another open folder is verified directly; never point it at copies. Example: {"check":"files","files":[{"path":"dist/main.js","contains":"export"}]}. Use its successful call ID as checklist evidence; choose checks relevant to the task.',
      prepareArguments: (args) => repairJsonStringFields(args, ["files"]) as never,
      parameters: {
        type: "object",
        required: ["check"],
        properties: {
          check: { type: "string", enum: [...checks, "files"] },
          timeout: {
            type: "integer",
            minimum: 1,
            maximum: 1800,
            description: "Seconds; default 300",
          },
          files: {
            type: "array",
            minItems: 1,
            maxItems: 16,
            items: {
              type: "object",
              required: ["path"],
              properties: {
                path: { type: "string", minLength: 1, maxLength: 512 },
                contains: { type: "string", minLength: 1, maxLength: 200 },
              },
            },
          },
        },
      },
      async execute(id, input, signal, onUpdate, ctx) {
        const params = input as unknown as {
          check: Check | "files";
          timeout?: number;
          files?: { path: string; contains?: string }[];
        };
        if (params.check === "files") {
          const roots = extraRoots ? await extraRoots().catch(() => []) : [];
          if (policy)
            for (const file of params.files ?? [])
              await policy.authorizeFile(ctx, file.path, false);
          const files = await verifyProjectFiles(root, params.files ?? [], signal, roots);
          return {
            content: [
              {
                type: "text",
                text: `Verified ${files.length} nonempty files: ${files.join(", ")}\nCheck ID: ${id}`,
              },
            ],
            details: {
              verification: {
                success: true,
                check: "files",
                files,
                digest: verificationDigest(files.join("\n")),
              },
            },
          };
        }
        const timeout = params.timeout ?? 300;
        if (!Number.isInteger(timeout) || timeout < 1 || timeout > 1800)
          throw new Error("timeout must be an integer from 1 to 1800 seconds.");
        const command = await planProjectCheck(root, params.check);
        signal?.throwIfAborted();
        const cacheKey = `project_verify\0${root}\0${params.check}\0${command}`;
        let fingerprintBefore: string | undefined;
        if (policy?.hasToolBeforeWorkspace(id)) {
          fingerprintBefore = policy.takeToolBeforeWorkspace(id);
        } else {
          fingerprintBefore = await workspaceSourceFingerprint(root);
        }
        if (fingerprintBefore) {
          const cached = verificationCache.get(cacheKey, fingerprintBefore);
          if (cached) {
            return {
              content: [
                {
                  type: "text",
                  text: `Passed ${command}\nCheck ID: ${id}\n${cachedVerificationMessage(cached, command)}`,
                },
              ],
              structuredContent: { exit_code: cached.exitCode },
              details: {
                piGuiVerificationCache: {
                  hit: true,
                  fingerprint: fingerprintBefore,
                  cachedAt: cached.cachedAt,
                },
                verification: {
                  success: true,
                  check: params.check,
                  command,
                  digest: cached.digest ?? verificationDigest(cached.output),
                  exitCode: cached.exitCode,
                },
              },
            };
          }
        }
        if (!policy) await approveLocalCommand(ctx, command, signal);
        signal?.throwIfAborted();
        const host =
          process.platform === "win32"
            ? createLocalPowerShellOperations()
            : createLocalBashOperations();
        const operations = policy
          ? {
              exec: (cmd: string, cwd: string, opts: Parameters<typeof host.exec>[2]) =>
                policy.execute(cmd, cwd, opts, ctx, host),
            }
          : undefined;
        const shell =
          process.platform === "win32"
            ? createPowerShellTool(root, { ...(operations ? { operations } : {}) })
            : createBashTool(root, { ...(operations ? { operations } : {}) });
        const result = await shell.execute(id, { command, timeout }, signal, onUpdate);
        const success = result.isError !== true;
        const output = result.content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n");
        const exitCode = (result.structuredContent as { exit_code?: unknown } | undefined)
          ?.exit_code;
        if (exitCode === 0 && result.isError !== true) {
          const fingerprintAfter = policy
            ? await policy.workspaceAfterFingerprint(id, root)
            : await workspaceSourceFingerprint(root);
          if (fingerprintAfter && fingerprintBefore === fingerprintAfter) {
            const truncated = truncateCachedOutput(output);
            verificationCache.set(cacheKey, {
              fingerprint: fingerprintBefore,
              output: truncated.text,
              literalOutputLength: truncated.literalLength,
              cachedAt: new Date().toISOString(),
              exitCode: 0,
              digest: verificationDigest(output),
            });
          }
        } else {
          verificationCache.delete(cacheKey);
        }
        return {
          ...result,
          content: result.content.map((part, index) =>
            part.type === "text" && index === 0
              ? {
                  ...part,
                  // The checklist needs this exact ID; without it the model guesses and gets rejected.
                  text: `${success ? "Passed" : "Failed"} ${command}\nCheck ID: ${id}\n${part.text}`,
                }
              : part,
          ),
          details: {
            ...result.details,
            verification: {
              success,
              check: params.check,
              command,
              digest: verificationDigest(output),
              ...(typeof exitCode === "number" ? { exitCode } : {}),
            },
          },
        };
      },
    });
  };
}
