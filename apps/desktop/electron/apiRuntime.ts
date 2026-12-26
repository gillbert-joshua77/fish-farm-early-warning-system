import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const API_HOST = "127.0.0.1";
export const API_PORT = 8000;
export const API_BASE_URL = `http://${API_HOST}:${API_PORT}`;
export const HEALTH_URL = `${API_BASE_URL}/api/v1/health`;

const READINESS_TIMEOUT_MS = 30000;
const READINESS_INITIAL_DELAY_MS = 250;
const READINESS_MAX_DELAY_MS = 1000;
const POLL_REQUEST_TIMEOUT_MS = 2000;
const GRACEFUL_SHUTDOWN_TIMEOUT_MS = 5000;
const FORCE_SHUTDOWN_WAIT_MS = 2000;
const MAX_RESTARTS = 3;
const RESTART_DELAY_MS = 1500;
const PORT_PROBE_TIMEOUT_MS = 500;

const WINDOWS_ENV_ALLOWLIST = [
  "SystemRoot",
  "windir",
  "SystemDrive",
  "ComSpec",
  "PATHEXT",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "LOCALAPPDATA",
  "APPDATA",
  "HOMEDRIVE",
  "HOMEPATH",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
];

const POSIX_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "USER", "LOGNAME"];

const EXPECTED_COMPONENT_NAMES = ["database", "live_stream", "evidence_store"] as const;

export type ApiRuntimePhase =
  | "idle"
  | "starting"
  | "ready"
  | "restarting"
  | "failed"
  | "stopped";

export interface ApiRuntimeStatus {
  phase: ApiRuntimePhase;
  /** Safe machine-readable code only. Never contains paths or secrets. */
  detail: string | null;
  pid: number | null;
  restartCount: number;
}

export interface StartResult {
  ok: boolean;
  detail: string | null;
  alreadyRunning?: boolean;
}

export interface RuntimeDirectories {
  baseDir: string;
  evidenceDir: string;
  liveDbPath: string;
  liveDbUrl: string;
}

export interface ApiRuntimeOptions {
  repoRoot?: string;
  apiHost?: string;
  port?: number;
  pythonExecutable?: string;
  /** True when running from the packaged application (bundled backend). */
  packaged?: boolean;
  /** Electron ``process.resourcesPath`` in packaged mode. */
  resourcesPath?: string;
  /** Explicit bundled backend executable path (overrides resource lookup). */
  backendExecutablePath?: string;
  /** Optional app-owned log file for the owned child process output. */
  logFilePath?: string;
  platform?: NodeJS.Platform;
  baseEnv?: NodeJS.ProcessEnv;
  runtimeBaseDir?: string;
  evidenceDir?: string;
  liveDbPath?: string;
  readinessTimeoutMs?: number;
  readinessInitialDelayMs?: number;
  readinessMaxDelayMs?: number;
  pollRequestTimeoutMs?: number;
  gracefulShutdownTimeoutMs?: number;
  maxRestarts?: number;
  restartDelayMs?: number;
  onStatus?: (status: ApiRuntimeStatus) => void;
  // Injectable seams for focused supervisor tests.
  spawnImpl?: typeof spawn;
  probeHealthImpl?: (url: string, timeoutMs: number) => Promise<unknown | null>;
  checkPortFreeImpl?: (host: string, port: number) => Promise<boolean>;
  forceKillTreeImpl?: (pid: number) => void;
}

export function resolveRepoRoot(startDir: string = __dirname): string {
  // Both electron/ (tests) and dist-electron/ (compiled) sit three levels
  // below the repository root: root/apps/desktop/<dir>.
  return path.resolve(startDir, "..", "..", "..");
}

export function resolvePythonExecutable(
  repoRoot: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return platform === "win32"
    ? path.join(repoRoot, ".venv", "Scripts", "python.exe")
    : path.join(repoRoot, ".venv", "bin", "python");
}

/**
 * Resolve the bundled backend executable inside the packaged resources folder.
 * The PyInstaller one-folder bundle is copied to
 * ``<resources>/backend/finora-backend`` by electron-builder.
 */
export function resolvePackagedBackendExecutable(
  resourcesPath: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const executableName = platform === "win32" ? "finora-backend.exe" : "finora-backend";
  return path.join(resourcesPath, "backend", "finora-backend", executableName);
}

export function toSqliteUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  return normalized.startsWith("/") ? `sqlite://${normalized}` : `sqlite:///${normalized}`;
}

export function isInsideRepo(targetPath: string, repoRoot: string): boolean {
  const relative = path.relative(path.resolve(repoRoot), path.resolve(targetPath));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function resolveRuntimeDirectories(baseDir?: string): RuntimeDirectories {
  const base = path.resolve(baseDir ?? path.join(os.tmpdir(), "finora-desktop-runtime"));
  const evidenceDir = path.join(base, "evidence");
  const liveDbPath = path.join(base, "live", "live_demo.db");
  return {
    baseDir: base,
    evidenceDir,
    liveDbPath,
    liveDbUrl: toSqliteUrl(liveDbPath),
  };
}

export function buildChildEnv(options: {
  repoRoot: string;
  evidenceDir: string;
  liveDbUrl: string;
  platform?: NodeJS.Platform;
  baseEnv?: NodeJS.ProcessEnv;
  /** The bundled backend carries its own modules; no PYTHONPATH is used. */
  packaged?: boolean;
}): NodeJS.ProcessEnv {
  const platform = options.platform ?? process.platform;
  const source = options.baseEnv ?? process.env;
  const allowlist = platform === "win32" ? WINDOWS_ENV_ALLOWLIST : POSIX_ENV_ALLOWLIST;
  const env: NodeJS.ProcessEnv = {};

  // Copy only minimal OS variables. Secrets, database URLs and unrelated
  // FINORA/FISHFARM/VITE variables from the parent are never copied.
  for (const key of allowlist) {
    const value = source[key];
    if (typeof value === "string" && value.length > 0) {
      env[key] = value;
    }
  }

  env.FINORA_DEMO_MODE = "1";
  env.FINORA_EVIDENCE_DIR = options.evidenceDir;
  env.FINORA_LIVE_DATABASE_URL = options.liveDbUrl;
  env.FINORA_LIVE_STREAM_ENABLED = "1";
  env.FINORA_LIVE_STREAM_INTERVAL_SECONDS = "5";
  if (options.packaged !== true) {
    env.PYTHONPATH = path.join(options.repoRoot, "apps", "api");
  }
  env.PYTHONDONTWRITEBYTECODE = "1";
  env.PYTHONUNBUFFERED = "1";
  return env;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isExpectedDemoHealth(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  if (value.status !== "ok" || value.mode !== "demo") {
    return false;
  }
  if (!Array.isArray(value.components)) {
    return false;
  }

  const statuses = new Map<string, { status: unknown; detail: unknown }>();
  for (const item of value.components) {
    if (!isRecord(item) || typeof item.name !== "string") {
      return false;
    }
    if (statuses.has(item.name)) {
      return false;
    }
    statuses.set(item.name, { status: item.status, detail: item.detail });
  }

  if (!EXPECTED_COMPONENT_NAMES.every((name) => statuses.has(name))) {
    return false;
  }

  const database = statuses.get("database");
  const liveStream = statuses.get("live_stream");
  const evidenceStore = statuses.get("evidence_store");

  return (
    database?.status === "unavailable" &&
    database.detail === "primary_database_not_used_in_demo_mode" &&
    liveStream?.status === "ready" &&
    evidenceStore?.status === "ready"
  );
}

async function defaultProbeHealth(url: string, timeoutMs: number): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function checkPortFree(
  host: string,
  port: number,
  timeoutMs: number = PORT_PROBE_TIMEOUT_MS,
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const done = (free: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(free);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(false));
    socket.once("error", () => done(true));
  });
}

function createForceKillTree(
  platform: NodeJS.Platform,
): (pid: number) => void {
  return (pid: number): void => {
    if (platform === "win32") {
      // Target only the process tree rooted at the child spawned by this app.
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      return;
    }
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // The process already exited.
    }
  };
}

function writeChildLog(stream: NodeJS.WriteStream, chunk: Buffer | string): void {
  const text = String(chunk);
  if (text.length > 0) {
    stream.write(`[api] ${text}`);
  }
}

export class ApiRuntimeSupervisor {
  private readonly repoRoot: string;
  private readonly apiHost: string;
  private readonly port: number;
  private readonly platform: NodeJS.Platform;
  private readonly baseEnv: NodeJS.ProcessEnv;
  private readonly packaged: boolean;
  private readonly backendExecutable: string;
  private readonly runtimeBaseDir: string;
  private readonly logFilePath: string | null;
  private readonly pythonExecutable: string;
  private readonly evidenceDir: string;
  private readonly liveDbPath: string;
  private readonly liveDbUrl: string;
  private readonly readinessTimeoutMs: number;
  private readonly readinessInitialDelayMs: number;
  private readonly readinessMaxDelayMs: number;
  private readonly pollRequestTimeoutMs: number;
  private readonly gracefulShutdownTimeoutMs: number;
  private readonly maxRestarts: number;
  private readonly restartDelayMs: number;
  private readonly onStatus?: (status: ApiRuntimeStatus) => void;
  private readonly spawnImpl: typeof spawn;
  private readonly probeHealthImpl: (url: string, timeoutMs: number) => Promise<unknown | null>;
  private readonly checkPortFreeImpl: (host: string, port: number) => Promise<boolean>;
  private readonly forceKillTreeImpl: (pid: number) => void;

  private child: ChildProcess | null = null;
  private phase: ApiRuntimePhase = "idle";
  private detail: string | null = null;
  private restartCount = 0;
  private stopping = false;
  private startPromise: Promise<StartResult> | null = null;
  private stopPromise: Promise<void> | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private readonly stopWaiters = new Set<() => void>();

  constructor(options: ApiRuntimeOptions = {}) {
    this.repoRoot = path.resolve(options.repoRoot ?? resolveRepoRoot());
    this.apiHost = options.apiHost ?? API_HOST;
    this.port = options.port ?? API_PORT;
    this.platform = options.platform ?? process.platform;
    this.baseEnv = options.baseEnv ?? process.env;
    this.packaged = options.packaged === true;
    this.backendExecutable = path.resolve(
      options.backendExecutablePath ??
        resolvePackagedBackendExecutable(
          options.resourcesPath ?? path.join(this.repoRoot, "unpackaged"),
          this.platform,
        ),
    );
    this.logFilePath =
      typeof options.logFilePath === "string" && options.logFilePath.length > 0
        ? path.resolve(options.logFilePath)
        : null;
    this.pythonExecutable =
      options.pythonExecutable ?? resolvePythonExecutable(this.repoRoot, this.platform);

    const dirs = resolveRuntimeDirectories(options.runtimeBaseDir);
    this.runtimeBaseDir = dirs.baseDir;
    this.evidenceDir = path.resolve(options.evidenceDir ?? dirs.evidenceDir);
    this.liveDbPath = path.resolve(options.liveDbPath ?? dirs.liveDbPath);
    this.liveDbUrl = toSqliteUrl(this.liveDbPath);

    this.readinessTimeoutMs = options.readinessTimeoutMs ?? READINESS_TIMEOUT_MS;
    this.readinessInitialDelayMs =
      options.readinessInitialDelayMs ?? READINESS_INITIAL_DELAY_MS;
    this.readinessMaxDelayMs = options.readinessMaxDelayMs ?? READINESS_MAX_DELAY_MS;
    this.pollRequestTimeoutMs = options.pollRequestTimeoutMs ?? POLL_REQUEST_TIMEOUT_MS;
    this.gracefulShutdownTimeoutMs =
      options.gracefulShutdownTimeoutMs ?? GRACEFUL_SHUTDOWN_TIMEOUT_MS;
    this.maxRestarts = options.maxRestarts ?? MAX_RESTARTS;
    this.restartDelayMs = options.restartDelayMs ?? RESTART_DELAY_MS;
    this.onStatus = options.onStatus;
    this.spawnImpl = options.spawnImpl ?? spawn;
    this.probeHealthImpl = options.probeHealthImpl ?? defaultProbeHealth;
    this.checkPortFreeImpl = options.checkPortFreeImpl ?? checkPortFree;
    this.forceKillTreeImpl =
      options.forceKillTreeImpl ?? createForceKillTree(this.platform);
  }

  get healthUrl(): string {
    return `http://${this.apiHost}:${this.port}/api/v1/health`;
  }

  get status(): ApiRuntimeStatus {
    const alive = this.child !== null && this.child.exitCode === null;
    return {
      phase: this.phase,
      detail: this.detail,
      pid: alive ? (this.child?.pid ?? null) : null,
      restartCount: this.restartCount,
    };
  }

  isActive(): boolean {
    return (
      (this.child !== null && this.child.exitCode === null) ||
      this.startPromise !== null ||
      this.restartTimer !== null
    );
  }

  start(): Promise<StartResult> {
    if (this.stopping) {
      return Promise.resolve({ ok: false, detail: "runtime_stopping" });
    }
    if (this.startPromise !== null) {
      return this.startPromise;
    }
    if (this.child !== null && this.child.exitCode === null && this.phase === "ready") {
      return Promise.resolve({ ok: true, detail: null, alreadyRunning: true });
    }
    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  stop(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    for (const waiter of [...this.stopWaiters]) {
      waiter();
    }
    this.stopWaiters.clear();

    if (this.stopPromise !== null) {
      return this.stopPromise;
    }
    this.stopPromise = this.stopInternal().finally(() => {
      this.stopPromise = null;
    });
    return this.stopPromise;
  }

  /** Last-resort synchronous cleanup for process exit hooks. */
  killOwnedChildSync(): void {
    this.stopping = true;
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const child = this.child;
    this.child = null;
    if (child !== null && child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // The child already exited.
      }
    }
  }

  /** Append owned-child output to the app-owned log file when configured. */
  private appendLogFile(text: string): void {
    if (this.logFilePath === null || text.length === 0) {
      return;
    }
    try {
      fs.mkdirSync(path.dirname(this.logFilePath), { recursive: true });
      fs.appendFileSync(this.logFilePath, text, { encoding: "utf8" });
    } catch {
      // Logging must never break the runtime supervisor.
    }
  }

  private setPhase(phase: ApiRuntimePhase, detail: string | null): void {
    this.phase = phase;
    this.detail = detail;
    if (this.onStatus !== undefined) {
      this.onStatus(this.status);
    }
  }

  private fail(detail: string): StartResult {
    this.setPhase("failed", detail);
    return { ok: false, detail };
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.stopping) {
        resolve();
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        this.stopWaiters.delete(onStop);
        resolve();
      }, ms);
      const onStop = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      this.stopWaiters.add(onStop);
    });
  }

  private buildPythonArgs(): string[] {
    return [
      "-m",
      "uvicorn",
      "app.main:app",
      "--host",
      this.apiHost,
      "--port",
      String(this.port),
      "--workers",
      "1",
    ];
  }

  // The packaged backend embeds the same FastAPI app and accepts the same
  // loopback host, port and single-worker limits.
  private buildPackagedArgs(): string[] {
    return [
      "--host",
      this.apiHost,
      "--port",
      String(this.port),
      "--workers",
      "1",
    ];
  }

  private async startInternal(): Promise<StartResult> {
    if (this.packaged) {
      // No repository fallback: a missing bundle is a hard unavailable state.
      if (!fs.existsSync(this.backendExecutable)) {
        return this.fail("backend_executable_missing");
      }
    } else {
      const apiDir = path.join(this.repoRoot, "apps", "api");

      if (!fs.existsSync(path.join(apiDir, "app", "main.py"))) {
        return this.fail("api_app_not_found");
      }
      // Only check existence. Never read the repository-root .env file.
      if (fs.existsSync(path.join(this.repoRoot, ".env"))) {
        return this.fail("root_env_present");
      }
      if (
        isInsideRepo(this.evidenceDir, this.repoRoot) ||
        isInsideRepo(this.liveDbPath, this.repoRoot)
      ) {
        return this.fail("runtime_dir_inside_repo");
      }
      if (!fs.existsSync(this.pythonExecutable)) {
        return this.fail("python_not_found");
      }
    }

    const portFree = await this.checkPortFreeImpl(this.apiHost, this.port);
    if (this.stopping) {
      return { ok: false, detail: "stopped" };
    }
    if (!portFree) {
      // Never touch whatever process already occupies the port.
      return this.fail("port_in_use");
    }

    try {
      fs.mkdirSync(this.evidenceDir, { recursive: true });
      fs.mkdirSync(path.dirname(this.liveDbPath), { recursive: true });
    } catch {
      return this.fail("runtime_dir_unavailable");
    }

    this.setPhase("starting", null);

    const env = buildChildEnv({
      repoRoot: this.repoRoot,
      evidenceDir: this.evidenceDir,
      liveDbUrl: this.liveDbUrl,
      platform: this.platform,
      baseEnv: this.baseEnv,
      packaged: this.packaged,
    });

    // Packaged mode runs the bundled executable from the app-owned runtime
    // directory, so a repository ``.env`` can never be picked up. Development
    // mode keeps the repository working directory and Python launch path.
    const command = this.packaged ? this.backendExecutable : this.pythonExecutable;
    const args = this.packaged ? this.buildPackagedArgs() : this.buildPythonArgs();
    const cwd = this.packaged ? this.runtimeBaseDir : this.repoRoot;

    let child: ChildProcess;
    try {
      child = this.spawnImpl(command, args, {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        detached: false,
      });
    } catch {
      return this.fail("spawn_failed");
    }

    this.child = child;
    const log = (stream: NodeJS.WriteStream, chunk: Buffer | string): void => {
      writeChildLog(stream, chunk);
      this.appendLogFile(String(chunk));
    };
    child.stdout?.on("data", (chunk: Buffer | string) => log(process.stdout, chunk));
    child.stderr?.on("data", (chunk: Buffer | string) => log(process.stderr, chunk));

    let exited = false;
    let settledExit = false;
    let exitResolver: ((code: number | null) => void) | null = null;
    const exitPromise = new Promise<number | null>((resolve) => {
      exitResolver = resolve;
    });

    const onChildGone = (code: number | null): void => {
      if (settledExit) {
        return;
      }
      settledExit = true;
      exited = true;
      if (this.child === child) {
        this.child = null;
      }
      if (exitResolver !== null) {
        exitResolver(code);
        exitResolver = null;
      }
      if (!this.stopping && this.phase === "ready") {
        this.handleUnexpectedExit();
      }
    };
    child.once("exit", (code: number | null) => onChildGone(code));
    child.once("error", () => onChildGone(null));

    const deadline = Date.now() + this.readinessTimeoutMs;
    let delay = this.readinessInitialDelayMs;
    let ready = false;
    let failureDetail = "readiness_timeout";

    while (!this.stopping && !exited && this.child === child && Date.now() < deadline) {
      const remaining = deadline - Date.now();
      const body = await this.probeHealthImpl(
        this.healthUrl,
        Math.min(this.pollRequestTimeoutMs, Math.max(1, remaining)),
      );
      if (this.stopping || exited || this.child !== child) {
        failureDetail = exited ? "child_exited" : "stopped";
        break;
      }
      if (body !== null) {
        if (isExpectedDemoHealth(body)) {
          ready = true;
          break;
        }
        failureDetail = "unexpected_health_response";
        break;
      }
      const pause = Math.min(delay, Math.max(0, deadline - Date.now()));
      await this.wait(pause);
      delay = Math.min(delay * 2, this.readinessMaxDelayMs);
    }

    if (this.stopping) {
      // stop() owns child termination and final phase transition.
      return { ok: false, detail: "stopped" };
    }

    if (!ready) {
      if (exited) {
        failureDetail = "child_exited";
      }
      const alive = this.child === child && child.exitCode === null;
      this.child = null;
      if (alive) {
        await this.terminateChild(child);
        await Promise.race([
          exitPromise,
          new Promise<void>((resolve) => setTimeout(resolve, 50)),
        ]);
      }
      if (this.stopping) {
        return { ok: false, detail: "stopped" };
      }
      return this.fail(failureDetail);
    }

    this.setPhase("ready", null);
    return { ok: true, detail: null };
  }

  private handleUnexpectedExit(): void {
    if (this.stopping) {
      return;
    }
    if (this.restartCount >= this.maxRestarts) {
      this.setPhase("failed", "restart_limit_reached");
      return;
    }
    this.scheduleRestart("child_exited");
  }

  private scheduleRestart(reason: string): void {
    if (this.stopping || this.restartTimer !== null) {
      return;
    }
    if (this.restartCount >= this.maxRestarts) {
      this.setPhase("failed", "restart_limit_reached");
      return;
    }
    this.restartCount += 1;
    this.setPhase("restarting", reason);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.stopping) {
        return;
      }
      void this.start()
        .then((result) => {
          if (result.ok || this.stopping) {
            return;
          }
          if (this.restartCount < this.maxRestarts) {
            this.scheduleRestart(result.detail ?? "restart_failed");
          } else {
            this.setPhase("failed", result.detail ?? "restart_failed");
          }
        })
        .catch(() => {
          if (!this.stopping && this.restartCount < this.maxRestarts) {
            this.scheduleRestart("restart_failed");
          }
        });
    }, this.restartDelayMs);
  }

  private async stopInternal(): Promise<void> {
    const child = this.child;
    this.child = null;
    if (child !== null) {
      await this.terminateChild(child);
    }
    if (this.startPromise !== null) {
      try {
        await this.startPromise;
      } catch {
        // Startup failure is already reported through status.
      }
    }
    this.setPhase("stopped", null);
    this.stopping = false;
  }

  private terminateChild(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.pid === undefined) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      let finished = false;
      let giveUpTimer: NodeJS.Timeout | undefined;
      const finish = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        clearTimeout(forceTimer);
        if (giveUpTimer !== undefined) {
          clearTimeout(giveUpTimer);
        }
        resolve();
      };

      const forceTimer = setTimeout(() => {
        if (child.exitCode === null) {
          const pid = child.pid;
          if (pid !== undefined) {
            try {
              this.forceKillTreeImpl(pid);
            } catch {
              // Best effort only for the owned process tree.
            }
          }
        }
        if (!finished) {
          giveUpTimer = setTimeout(finish, FORCE_SHUTDOWN_WAIT_MS);
        }
      }, this.gracefulShutdownTimeoutMs);

      child.once("exit", finish);

      try {
        if (this.platform === "win32") {
          // The venv python.exe is a launcher with the real worker as a
          // child. On Windows Node cannot send Ctrl+C to that console, so
          // terminate only the owned process tree rooted at our child PID.
          const pid = child.pid;
          if (pid !== undefined) {
            this.forceKillTreeImpl(pid);
          }
          if (child.exitCode === null) {
            child.kill();
          }
        } else {
          child.kill("SIGTERM");
        }
      } catch {
        // The child already exited.
      }

      if (child.exitCode !== null) {
        finish();
      }
    });
  }
}
