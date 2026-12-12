import { app } from "electron";
import { autoUpdater } from "electron-updater";
import type { AppUpdateState } from "../../contracts/app-update";

const INITIAL_CHECK_DELAY_MS = 10_000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const ERROR_RETRY_DELAY_MS = 5 * 60 * 1000;

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 300 ? `${message.slice(0, 297)}…` : message;
}

/**
 * Downloads published NSIS releases with electron-updater and hands the state to
 * the renderer. Portable builds cannot replace themselves, so they stay idle.
 */
export class AppUpdater {
  readonly supported: boolean;
  private state: AppUpdateState = { status: "idle" };
  private checkInFlight: Promise<AppUpdateState> | undefined;
  private initialTimer: ReturnType<typeof setTimeout> | undefined;
  private interval: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(private readonly broadcast: (state: AppUpdateState) => void) {
    this.supported =
      app.isPackaged && process.platform === "win32" && !process.env.PORTABLE_EXECUTABLE_DIR;
    if (!this.supported) return;

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.logger = console;
    // Staging/test feeds can point the packaged app at a local latest.yml.
    const feedUrl = process.env.PI_APP_UPDATE_FEED_URL?.trim();
    if (feedUrl) autoUpdater.setFeedURL({ provider: "generic", url: feedUrl });
    autoUpdater.on("checking-for-update", () => this.publish({ status: "checking" }));
    autoUpdater.on("update-available", (info) => {
      this.clearErrorRetry();
      this.publish({ status: "available", version: info.version });
    });
    autoUpdater.on("update-not-available", () => {
      this.clearErrorRetry();
      this.publish({ status: "idle" });
    });
    autoUpdater.on("download-progress", (progress) => {
      if (this.state.status !== "downloading") return;
      this.publish({
        ...this.state,
        percent: Math.min(100, Math.max(0, Math.round(progress.percent))),
      });
    });
    autoUpdater.on("update-downloaded", (info) => {
      this.clearErrorRetry();
      this.publish({ status: "ready", version: info.version });
    });
    autoUpdater.on("error", (error) => {
      this.publish({ status: "error", error: errorMessage(error) });
      // A transient network failure must not hide the update for four hours.
      this.scheduleErrorRetry();
    });
  }

  /** Starts the periodic background check; the renderer only reflects the result. */
  start(): void {
    if (!this.supported || this.stopped) return;
    this.initialTimer = setTimeout(() => {
      this.initialTimer = undefined;
      this.checkInBackground();
    }, INITIAL_CHECK_DELAY_MS);
    this.interval = setInterval(() => this.checkInBackground(), CHECK_INTERVAL_MS);
  }

  private checkInBackground(): void {
    this.check().catch((error: unknown) =>
      console.error("[updater] background check failed", error),
    );
  }

  dispose(): void {
    this.stopped = true;
    if (this.initialTimer) clearTimeout(this.initialTimer);
    if (this.interval) clearInterval(this.interval);
    this.clearErrorRetry();
    this.initialTimer = undefined;
    this.interval = undefined;
  }

  private clearErrorRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private scheduleErrorRetry(): void {
    if (!this.supported || this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.checkInBackground();
    }, ERROR_RETRY_DELAY_MS);
  }

  getState(): AppUpdateState {
    return this.state;
  }

  async check(): Promise<AppUpdateState> {
    if (
      !this.supported ||
      this.stopped ||
      this.state.status === "downloading" ||
      this.state.status === "ready"
    ) {
      return this.state;
    }
    if (this.checkInFlight) return this.checkInFlight;
    this.publish({ status: "checking" });
    const run = autoUpdater
      .checkForUpdates()
      .then(() => this.state)
      .catch((error: unknown) => {
        this.publish({ status: "error", error: errorMessage(error) });
        return this.state;
      })
      .finally(() => {
        this.checkInFlight = undefined;
      });
    this.checkInFlight = run;
    return run;
  }

  async download(): Promise<AppUpdateState> {
    if (!this.supported || this.state.status !== "available") return this.state;
    this.publish({ status: "downloading", version: this.state.version, percent: 0 });
    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      this.publish({ status: "error", error: errorMessage(error) });
    }
    return this.state;
  }

  /** Installs a fully downloaded update and restarts; no-op unless it is ready. */
  install(): boolean {
    if (!this.supported || this.state.status !== "ready") return false;
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return true;
  }

  /** Test-only: lets core specs drive the button without a published release. */
  publishForTest(state: AppUpdateState): void {
    this.publish(state);
  }

  private publish(state: AppUpdateState): void {
    this.state = state;
    this.broadcast(state);
  }
}
