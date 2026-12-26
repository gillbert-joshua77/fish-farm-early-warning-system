import type { ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiRuntimeSupervisor,
  buildChildEnv,
  isExpectedDemoHealth,
  isInsideRepo,
  resolvePackagedBackendExecutable,
  resolvePythonExecutable,
  resolveRepoRoot,
  resolveRuntimeDirectories,
  type ApiRuntimeOptions,
} from "./apiRuntime";

class FakeChild extends EventEmitter {
  pid: number;
  exitCode: number | null = null;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  killCalls: Array<string | number | undefined> = [];
  private readonly onKill: (child: FakeChild, signal?: string | number) => void;

  constructor(
    pid: number,
    onKill: (child: FakeChild, signal?: string | number) => void,
  ) {
    super();
    this.pid = pid;
    this.onKill = onKill;
  }

  kill(signal?: string | number): boolean {
    this.killCalls.push(signal);
    this.onKill(this, signal);
    return true;
  }

  simulateExit(code: number | null = 0): void {
    if (this.exitCode !== null) {
      return;
    }
    this.exitCode = code;
    this.emit("exit", code, null);
  }
}

interface HarnessOptions {
  probeHealthImpl?: (url: string, timeoutMs: number) => Promise<unknown | null>;
  checkPortFreeImpl?: (host: string, port: number) => Promise<boolean>;
  killBehavior?: (child: FakeChild) => (signal?: string | number) => void;
  gracefulShutdownTimeoutMs?: number;
  readinessTimeoutMs?: number;
  restartDelayMs?: number;
}

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeTempRepo(): string {
  const root = makeTempDir("finora-rt-repo-");
  fs.mkdirSync(path.join(root, "apps", "api", "app"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps", "api", "app", "main.py"), "");
  const python = resolvePythonExecutable(root, process.platform);
  fs.mkdirSync(path.dirname(python), { recursive: true });
  fs.writeFileSync(python, "");
  return root;
}

function healthyBody(): Record<string, unknown> {
  return {
    status: "ok",
    service: "Fish Farm Early-Warning API",
    version: "0.1.0",
    mode: "demo",
    components: [
      {
        name: "database",
        status: "unavailable",
        detail: "primary_database_not_used_in_demo_mode",
      },
      { name: "live_stream", status: "ready", detail: "simulated_stream_running" },
      {
        name: "evidence_store",
        status: "ready",
        detail: "evidence_store_configured",
      },
    ],
  };
}

function createHarness(options: HarnessOptions = {}) {
  const repoRoot = makeTempRepo();
  const runtimeBaseDir = makeTempDir("finora-rt-data-");
  const children: FakeChild[] = [];
  let nextPid = 4200;

  const spawnMock = vi.fn((): ChildProcess => {
    const child = new FakeChild(nextPid, (current, signal) => {
      if (options.killBehavior !== undefined) {
        options.killBehavior(current)(signal);
      } else {
        current.simulateExit(0);
      }
    });
    nextPid += 1;
    children.push(child);
    return child as unknown as ChildProcess;
  });

  const forceKill = vi.fn((pid: number) => {
    const child = children.find((candidate) => candidate.pid === pid);
    child?.simulateExit(null);
  });

  const probeHealthImpl =
    options.probeHealthImpl ?? (async () => healthyBody());
  const checkPortFreeImpl =
    options.checkPortFreeImpl ?? (async () => true);

  const supervisorOptions: ApiRuntimeOptions = {
    repoRoot,
    runtimeBaseDir,
    port: 8000,
    readinessTimeoutMs: options.readinessTimeoutMs ?? 400,
    readinessInitialDelayMs: 5,
    readinessMaxDelayMs: 15,
    pollRequestTimeoutMs: 50,
    gracefulShutdownTimeoutMs: options.gracefulShutdownTimeoutMs ?? 30,
    restartDelayMs: options.restartDelayMs ?? 15,
    maxRestarts: 2,
    spawnImpl: spawnMock as unknown as typeof spawn,
    probeHealthImpl,
    checkPortFreeImpl,
    forceKillTreeImpl: forceKill,
  };

  const supervisor = new ApiRuntimeSupervisor(supervisorOptions);
  return {
    supervisor,
    children,
    spawnMock,
    forceKill,
    repoRoot,
    runtimeBaseDir,
  };
}

async function waitFor(
  condition: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error("waitFor timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // The temp directory may already be gone.
    }
  }
});

describe("ApiRuntimeSupervisor", () => {
  it("launches the child and becomes ready after the demo health check", async () => {
    const { supervisor, children, spawnMock, repoRoot } = createHarness();

    const result = await supervisor.start();

    expect(result).toEqual({ ok: true, detail: null });
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(children).toHaveLength(1);

    const [command, args, spawnOptions] = spawnMock.mock.calls[0] as unknown as [
      string,
      string[],
      Record<string, unknown>,
    ];
    expect(command).toBe(resolvePythonExecutable(repoRoot, process.platform));
    expect(args).toEqual([
      "-m",
      "uvicorn",
      "app.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      "8000",
      "--workers",
      "1",
    ]);
    expect(spawnOptions.cwd).toBe(repoRoot);
    expect(spawnOptions.detached).toBe(false);
    expect(supervisor.status.phase).toBe("ready");
    expect(supervisor.status.pid).toBe(children[0].pid);
    expect(resolveRepoRoot()).not.toBe(repoRoot);

    expect(isExpectedDemoHealth(healthyBody())).toBe(true);
    expect(
      isExpectedDemoHealth({ ...healthyBody(), mode: "normal" }),
    ).toBe(false);
    expect(
      isExpectedDemoHealth({ ...healthyBody(), status: "degraded" }),
    ).toBe(false);
    expect(isExpectedDemoHealth(null)).toBe(false);

    await supervisor.stop();
  });

  it("passes the demo-mode environment and disposable storage to the child", async () => {
    const { supervisor, spawnMock, runtimeBaseDir, repoRoot } = createHarness();

    await supervisor.start();

    const spawnCall = spawnMock.mock.calls[0] as unknown as [
      string,
      string[],
      { env: NodeJS.ProcessEnv },
    ];
    const env = spawnCall[2].env;
    const dirs = resolveRuntimeDirectories(runtimeBaseDir);

    expect(env.FINORA_DEMO_MODE).toBe("1");
    expect(env.FINORA_LIVE_STREAM_ENABLED).toBe("1");
    expect(env.FINORA_EVIDENCE_DIR).toBe(dirs.evidenceDir);
    expect(env.FINORA_LIVE_DATABASE_URL).toBe(dirs.liveDbUrl);
    expect(env.PYTHONPATH).toBe(path.join(repoRoot, "apps", "api"));
    expect(env.PYTHONDONTWRITEBYTECODE).toBe("1");

    await supervisor.stop();
  });

  it("resolves evidence and live stores outside the repository", () => {
    const runtimeBaseDir = makeTempDir("finora-rt-data-");
    const dirs = resolveRuntimeDirectories(runtimeBaseDir);
    const repoRoot = resolveRepoRoot();

    expect(dirs.evidenceDir.startsWith(runtimeBaseDir)).toBe(true);
    expect(dirs.liveDbPath.startsWith(runtimeBaseDir)).toBe(true);
    expect(isInsideRepo(dirs.evidenceDir, repoRoot)).toBe(false);
    expect(isInsideRepo(dirs.liveDbPath, repoRoot)).toBe(false);
    expect(dirs.liveDbUrl.startsWith("sqlite:///")).toBe(true);

    const defaultDirs = resolveRuntimeDirectories();
    expect(isInsideRepo(defaultDirs.evidenceDir, repoRoot)).toBe(false);
    expect(isInsideRepo(defaultDirs.liveDbPath, repoRoot)).toBe(false);
  });

  it("removes database URLs and credentials from the child environment", () => {
    const repoRoot = makeTempRepo();
    const dirs = resolveRuntimeDirectories(makeTempDir("finora-rt-data-"));
    const baseEnv: NodeJS.ProcessEnv = {
      SystemRoot: "C:\\Windows",
      windir: "C:\\Windows",
      PATH: "/usr/bin",
      HOME: "/home/tester",
      FISHFARM_DATABASE_URL: "sqlite:///protected.db",
      WEATHERAPI_API_KEY: "secret-key",
      FINORA_EVIDENCE_DIR: "C:\\wrong-evidence",
      FINORA_WEATHER_LOCATION: "Somewhere",
      VITE_API_BASE_URL: "http://example.invalid",
      SECRET_TOKEN: "token-value",
    };

    const env = buildChildEnv({
      repoRoot,
      evidenceDir: dirs.evidenceDir,
      liveDbUrl: dirs.liveDbUrl,
      baseEnv,
    });

    expect(env.FISHFARM_DATABASE_URL).toBeUndefined();
    expect(env.WEATHERAPI_API_KEY).toBeUndefined();
    expect(env.FINORA_WEATHER_LOCATION).toBeUndefined();
    expect(env.VITE_API_BASE_URL).toBeUndefined();
    expect(env.SECRET_TOKEN).toBeUndefined();
    expect(env.FINORA_EVIDENCE_DIR).toBe(dirs.evidenceDir);
    expect(env.FINORA_DEMO_MODE).toBe("1");

    const allowedOsKeys = Object.keys(env).filter(
      (key) =>
        !key.startsWith("FINORA_") &&
        !key.startsWith("PYTHON") &&
        key !== "PYTHONPATH",
    );
    for (const key of allowedOsKeys) {
      expect(["SystemRoot", "windir", "PATH", "HOME"]).toContain(key);
    }
  });

  it("fails with a safe code after the readiness timeout and stops the child", async () => {
    const { supervisor, children } = createHarness({
      probeHealthImpl: async () => null,
      readinessTimeoutMs: 40,
    });

    const result = await supervisor.start();

    expect(result).toEqual({ ok: false, detail: "readiness_timeout" });
    expect(supervisor.status.phase).toBe("failed");
    expect(supervisor.status.detail).toBe("readiness_timeout");
    expect(supervisor.status.detail ?? "").not.toContain(path.sep);
    expect(children[0].exitCode).not.toBeNull();
    expect(supervisor.isActive()).toBe(false);
  });

  it("handles an early child exit during startup", async () => {
    const { supervisor, children } = createHarness({
      probeHealthImpl: async () => null,
      readinessTimeoutMs: 1000,
    });

    const startPromise = supervisor.start();
    await waitFor(() => children.length === 1);
    children[0].simulateExit(1);
    const result = await startPromise;

    expect(result).toEqual({ ok: false, detail: "child_exited" });
    expect(supervisor.status.phase).toBe("failed");
    expect(supervisor.isActive()).toBe(false);
  });

  it("does not spawn or kill anything when the port is occupied", async () => {
    const { supervisor, spawnMock, forceKill, children } = createHarness({
      checkPortFreeImpl: async () => false,
    });

    const result = await supervisor.start();

    expect(result).toEqual({ ok: false, detail: "port_in_use" });
    expect(spawnMock).not.toHaveBeenCalled();
    expect(forceKill).not.toHaveBeenCalled();
    expect(children).toHaveLength(0);
    expect(supervisor.status.phase).toBe("failed");
  });

  it("prevents duplicate starts", async () => {
    const { supervisor, spawnMock } = createHarness();

    const first = supervisor.start();
    const second = supervisor.start();
    expect(second).toBe(first);
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(firstResult.ok).toBe(true);
    expect(secondResult.ok).toBe(true);
    expect(spawnMock).toHaveBeenCalledTimes(1);

    const third = await supervisor.start();
    expect(third).toEqual({ ok: true, detail: null, alreadyRunning: true });
    expect(spawnMock).toHaveBeenCalledTimes(1);

    await supervisor.stop();
  });

  it("stops idempotently", async () => {
    const { supervisor, children } = createHarness();
    await supervisor.start();

    await Promise.all([supervisor.stop(), supervisor.stop()]);
    await supervisor.stop();

    expect(children).toHaveLength(1);
    expect(children[0].exitCode).not.toBeNull();
    expect(supervisor.status.phase).toBe("stopped");
    expect(supervisor.isActive()).toBe(false);
  });

  it("stops cleanly while readiness polling is active", async () => {
    let probeCalls = 0;
    const { supervisor, children } = createHarness({
      probeHealthImpl: async () => {
        probeCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return null;
      },
      readinessTimeoutMs: 5000,
    });

    const startPromise = supervisor.start();
    await waitFor(() => probeCalls > 0);
    const stopPromise = supervisor.stop();
    const [startResult] = await Promise.all([startPromise, stopPromise]);

    expect(startResult.ok).toBe(false);
    expect(supervisor.status.phase).toBe("stopped");
    expect(children[0].exitCode).not.toBeNull();
    expect(supervisor.isActive()).toBe(false);
  });

  it("restarts once after the owned child exits and becomes ready again", async () => {
    const { supervisor, children, spawnMock } = createHarness();

    await supervisor.start();
    expect(supervisor.status.pid).toBe(children[0].pid);

    children[0].simulateExit(1);
    await waitFor(
      () => supervisor.status.phase === "ready" && children.length === 2,
    );

    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(supervisor.status.pid).toBe(children[1].pid);
    expect(supervisor.status.restartCount).toBe(1);

    await supervisor.stop();
    expect(children[1].exitCode).not.toBeNull();
  });

  it("forces shutdown for only the owned process tree", async () => {
    const { supervisor, children, forceKill, spawnMock } = createHarness({
      killBehavior: () => () => {
        // Ignore the graceful request to exercise the forced path.
      },
      gracefulShutdownTimeoutMs: 15,
    });

    await supervisor.start();
    const ownedPid = children[0].pid;
    await supervisor.stop();

    expect(forceKill).toHaveBeenCalledTimes(1);
    expect(forceKill).toHaveBeenCalledWith(ownedPid);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(supervisor.status.phase).toBe("stopped");
    expect(supervisor.isActive()).toBe(false);
  });
});

function makePackagedResources(withExecutable: boolean): string {
  const resourcesPath = makeTempDir("finora-rt-resources-");
  const executable = resolvePackagedBackendExecutable(resourcesPath, process.platform);
  if (withExecutable) {
    fs.mkdirSync(path.dirname(executable), { recursive: true });
    fs.writeFileSync(executable, "");
  }
  return resourcesPath;
}

function createPackagedHarness(options: { withExecutable: boolean }) {
  const resourcesPath = makePackagedResources(options.withExecutable);
  const runtimeBaseDir = makeTempDir("finora-rt-packaged-data-");
  const children: FakeChild[] = [];
  const spawnMock = vi.fn((): ChildProcess => {
    const child = new FakeChild(7100, (current) => current.simulateExit(0));
    children.push(child);
    return child as unknown as ChildProcess;
  });

  const supervisor = new ApiRuntimeSupervisor({
    packaged: true,
    resourcesPath,
    runtimeBaseDir,
    port: 8000,
    readinessTimeoutMs: 400,
    readinessInitialDelayMs: 5,
    readinessMaxDelayMs: 15,
    pollRequestTimeoutMs: 50,
    gracefulShutdownTimeoutMs: 30,
    restartDelayMs: 15,
    spawnImpl: spawnMock as unknown as typeof spawn,
    probeHealthImpl: async () => healthyBody(),
    checkPortFreeImpl: async () => true,
    forceKillTreeImpl: vi.fn(),
    baseEnv: {
      SystemRoot: "C:\Windows",
      FISHFARM_DATABASE_URL: "sqlite:///protected/fishfarm.db",
      WEATHERAPI_API_KEY: "secret-key",
      VITE_API_BASE_URL: "http://example.invalid",
    },
  });

  return { supervisor, resourcesPath, runtimeBaseDir, children, spawnMock };
}

describe("ApiRuntimeSupervisor packaged mode", () => {
  it("launches the bundled backend executable without PYTHONPATH or inherited secrets", async () => {
    const { supervisor, resourcesPath, runtimeBaseDir, spawnMock } =
      createPackagedHarness({ withExecutable: true });

    const result = await supervisor.start();
    expect(result).toEqual({ ok: true, detail: null });

    const [command, args, spawnOptions] = spawnMock.mock.calls[0] as unknown as [
      string,
      string[],
      { cwd: string; env: NodeJS.ProcessEnv },
    ];

    expect(command).toBe(
      resolvePackagedBackendExecutable(resourcesPath, process.platform),
    );
    expect(args).toEqual(["--host", "127.0.0.1", "--port", "8000", "--workers", "1"]);
    expect(spawnOptions.cwd).toBe(runtimeBaseDir);
    expect(spawnOptions.env.PYTHONPATH).toBeUndefined();
    expect(spawnOptions.env.FINORA_DEMO_MODE).toBe("1");
    expect(spawnOptions.env.FINORA_LIVE_STREAM_ENABLED).toBe("1");
    expect(spawnOptions.env.FINORA_LIVE_STREAM_INTERVAL_SECONDS).toBe("5");
    expect(spawnOptions.env.FINORA_LIVE_DATABASE_URL).toContain("live_demo.db");
    expect(spawnOptions.env.FINORA_EVIDENCE_DIR).toContain("evidence");
    expect(spawnOptions.env.FISHFARM_DATABASE_URL).toBeUndefined();
    expect(spawnOptions.env.WEATHERAPI_API_KEY).toBeUndefined();
    expect(spawnOptions.env.VITE_API_BASE_URL).toBeUndefined();

    await supervisor.stop();
  });

  it("reports an unavailable state when the bundled executable is missing", async () => {
    const { supervisor, spawnMock } = createPackagedHarness({
      withExecutable: false,
    });

    const result = await supervisor.start();

    expect(result).toEqual({ ok: false, detail: "backend_executable_missing" });
    expect(spawnMock).not.toHaveBeenCalled();
    expect(supervisor.status.phase).toBe("failed");
  });

  it("builds a minimal child environment without PYTHONPATH when packaged", () => {
    const env = buildChildEnv({
      repoRoot: "C:\repo",
      evidenceDir: "C:\data\evidence",
      liveDbUrl: "sqlite:///C:/data/live/live_demo.db",
      platform: "win32",
      baseEnv: { SystemRoot: "C:\Windows", WEATHERAPI_API_KEY: "secret" },
      packaged: true,
    });

    expect(env.PYTHONPATH).toBeUndefined();
    expect(env.WEATHERAPI_API_KEY).toBeUndefined();
    expect(env.FINORA_DEMO_MODE).toBe("1");
  });
});
