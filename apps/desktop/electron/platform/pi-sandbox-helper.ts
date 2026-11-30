import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, cp, mkdir, readFile, stat, writeFile, access } from "node:fs/promises";
import { join } from "node:path";

/** Keep the executable outside the agent's editable checkout; never invoke another agent. */
export async function preparePiSandboxHelper(
  appPath: string,
  resourcesPath: string,
  userData: string,
  packaged: boolean,
): Promise<string | undefined> {
  if (process.platform !== "win32") return undefined;
  const source = packaged
    ? join(resourcesPath, "sandbox", "pi-sandbox-windows.exe")
    : join(appPath, "build", "native", "pi-sandbox-windows.exe");
  let bytes: Buffer;
  try {
    bytes = await readFile(source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      console.warn("[pi-sandbox] Native helper missing; sandbox commands will fail closed.");
      return undefined;
    }
    throw error;
  }
  const hash = createHash("sha256").update(bytes).digest("hex");
  const directory = join(userData, "pi-sandbox", "bin", hash);
  await mkdir(directory, { recursive: true });
  const target = join(directory, "pi-sandbox-windows.exe");
  try {
    await copyFile(source, target, constants.COPYFILE_EXCL);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  if (
    createHash("sha256")
      .update(await readFile(target))
      .digest("hex") !== hash
  )
    throw new Error(
      "Pi sandbox helper failed its integrity check. The original file was retained.",
    );
  return target;
}

/** Read-only toolchain cache: never expose the user's home/configuration to AppContainer. */
export async function preparePiSandboxRuntime(userData: string): Promise<readonly string[]> {
  if (process.platform !== "win32") return [];
  const source = join(process.env.ProgramFiles ?? "C:/Program Files", "nodejs");
  let info;
  try {
    info = await stat(join(source, "node.exe"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const stamp = createHash("sha256")
    .update(`${info.size}:${info.mtimeMs}`)
    .digest("hex")
    .slice(0, 20);
  const target = join(userData, "pi-sandbox", "runtime", `node-${stamp}`);
  try {
    await access(join(target, ".ready"));
    return [target];
  } catch {
    /* Incomplete cache is retained and completed, never removed. */
  }
  await mkdir(target, { recursive: true });
  for (const name of ["node.exe", "npm.cmd", "npm.ps1"])
    await copyFile(join(source, name), join(target, name));
  await mkdir(join(target, "node_modules"), { recursive: true });
  await cp(join(source, "node_modules", "npm"), join(target, "node_modules", "npm"), {
    recursive: true,
    dereference: false,
  });
  await writeFile(join(target, ".ready"), stamp, "utf8");
  return [target];
}
