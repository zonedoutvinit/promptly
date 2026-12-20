//src/main/sandboxRunner.ts
import { execFile, spawn, ChildProcess } from "child_process";
import { promisify } from "util";
import fs from "fs";
import os from "os";
import path from "path";
import type {
  SandboxErrorKind,
  SandboxLanguage,
  SandboxRunRequest,
  SandboxRunResult,
  SandboxToolchainInfo,
} from "../shared/types";

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024; // 256 KB
const MAX_CODE_BYTES = 512 * 1024; // 512 KB

interface ActiveRunEntry {
  child: ChildProcess;
  tempDir: string;
  cancel: () => void;
}

const activeRuns = new Map<string, ActiveRunEntry>();

const EXECUTABLE_LANGUAGES: readonly SandboxLanguage[] = [
  "python",
  "javascript",
  "typescript",
  "rust",
  "go",
  "sql",
];

function buildMinimalEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH || "",
    HOME: os.tmpdir(),
    TMPDIR: os.tmpdir(),
    TEMP: os.tmpdir(),
    TMP: os.tmpdir(),
    LANG: process.env.LANG || "C.UTF-8",
    LC_ALL: process.env.LC_ALL || "C.UTF-8",
    // Keep Go/Cargo/Python from hanging on network/telemetry prompts
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONUNBUFFERED: "1",
    NO_UPDATE_NOTIFIER: "1",
  };

  if (process.platform === "win32") {
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    if (process.env.COMSPEC) env.COMSPEC = process.env.COMSPEC;
  }

  return env;
}

async function checkBinary(
  command: string,
  versionArgs: string[],
): Promise<{ available: boolean; version?: string; reason?: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(command, versionArgs, {
      timeout: 4_000,
      env: buildMinimalEnv(),
      windowsHide: true,
    });
    const raw = (stdout || stderr || "").trim().split(/\r?\n/)[0];
    return { available: true, version: raw || undefined };
  } catch (err: any) {
    if (err?.code === "ENOENT") {
      return { available: false, reason: `${command} not found in PATH` };
    }
    return {
      available: false,
      reason: err?.message || `Failed to probe ${command}`,
    };
  }
}

export async function probeSandboxToolchains(): Promise<
  Record<SandboxLanguage, SandboxToolchainInfo>
> {
  const [py3, py, node, rustc, go, sqlite3] = await Promise.all([
    checkBinary("python3", ["--version"]),
    checkBinary("python", ["--version"]),
    checkBinary("node", ["--version"]),
    checkBinary("rustc", ["--version"]),
    checkBinary("go", ["version"]),
    checkBinary("sqlite3", ["--version"]),
  ]);

  const pythonProbe = py3.available
    ? { cmd: "python3", ...py3 }
    : { cmd: "python", ...py };
  const nodeVersionMajor = (() => {
    const m = /^v?(\d+)\./.exec(node.version || "");
    return m ? Number(m[1]) : 0;
  })();

  return {
    python: {
      language: "python",
      available: pythonProbe.available,
      command: pythonProbe.cmd,
      version: pythonProbe.version,
      reason: pythonProbe.reason,
    },
    javascript: {
      language: "javascript",
      available: node.available,
      command: "node",
      version: node.version,
      reason: node.reason,
    },
    typescript: {
      language: "typescript",
      available: node.available && nodeVersionMajor >= 22,
      command: "node",
      version: node.version,
      reason: !node.available
        ? node.reason
        : nodeVersionMajor < 22
          ? `Node ${node.version} lacks built-in TS stripping (requires Node 22+)`
          : undefined,
    },
    rust: {
      language: "rust",
      available: rustc.available,
      command: "rustc",
      version: rustc.version,
      reason: rustc.reason,
    },
    go: {
      language: "go",
      available: go.available,
      command: "go",
      version: go.version,
      reason: go.reason,
    },
    sql: {
      language: "sql",
      available: sqlite3.available,
      command: "sqlite3",
      version: sqlite3.version,
      reason: sqlite3.reason,
    },
  };
}

function classifyError(
  errorKind: SandboxErrorKind,
  stderr: string,
  exitCode: number | null,
): SandboxErrorKind {
  if (errorKind !== "none") return errorKind;
  if (exitCode === 0) return "none";

  const lower = stderr.toLowerCase();
  if (
    lower.includes("modulenotfounderror") ||
    lower.includes("no module named") ||
    lower.includes("cannot find module") ||
    lower.includes("err_module_not_found") ||
    lower.includes("command not found") ||
    lower.includes("enoent")
  ) {
    return "toolchain_missing";
  }

  return "code";
}

function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } else {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
      setTimeout(() => {
        if (!child.killed && child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            // already exited
          }
        }
      }, 1_500).unref();
    }
  } catch {
    // ignore cleanup failures
  }
}

export function cancelSandboxRun(runId: string): boolean {
  const entry = activeRuns.get(runId);
  if (!entry) return false;
  entry.cancel();
  return true;
}

export async function runSandboxCode(
  request: SandboxRunRequest,
): Promise<SandboxRunResult> {
  const startedAt = Date.now();
  const runId = request?.runId || `run-${Date.now()}`;
  const lang = request?.language as SandboxLanguage;

  if (!EXECUTABLE_LANGUAGES.includes(lang)) {
    return {
      runId,
      accepted: false,
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      truncated: false,
      durationMs: Date.now() - startedAt,
      errorKind: "policy_blocked",
      errorMessage: `Language "${request?.language}" is not allowed for host execution.`,
    };
  }

  const code = typeof request.code === "string" ? request.code : "";
  if (Buffer.byteLength(code, "utf8") > MAX_CODE_BYTES) {
    return {
      runId,
      accepted: false,
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      truncated: false,
      durationMs: Date.now() - startedAt,
      errorKind: "io",
      errorMessage: `Source exceeds maximum allowed size (${MAX_CODE_BYTES} bytes).`,
    };
  }

  const toolchains = await probeSandboxToolchains();
  const toolchain = toolchains[lang];
  if (!toolchain?.available) {
    return {
      runId,
      accepted: false,
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      truncated: false,
      durationMs: Date.now() - startedAt,
      errorKind: "toolchain_missing",
      errorMessage: toolchain?.reason || `${lang} toolchain is not available.`,
    };
  }

  const timeoutMs = Math.min(
    Math.max(request.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500),
    MAX_TIMEOUT_MS,
  );
  const maxOutputBytes = Math.min(
    Math.max(request.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES, 1024),
    2 * 1024 * 1024,
  );

  const tempDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "promptly-sandbox-"),
  );

  let command = toolchain.command;
  let args: string[] = [];

  try {
    switch (lang) {
      case "python": {
        const filePath = path.join(tempDir, "main.py");
        await fs.promises.writeFile(filePath, code, "utf8");
        args = [filePath];
        break;
      }
      case "javascript": {
        const filePath = path.join(tempDir, "main.mjs");
        await fs.promises.writeFile(filePath, code, "utf8");
        args = [filePath];
        break;
      }
      case "typescript": {
        const filePath = path.join(tempDir, "main.ts");
        await fs.promises.writeFile(filePath, code, "utf8");
        args = ["--experimental-strip-types", filePath];
        break;
      }
      case "go": {
        const filePath = path.join(tempDir, "main.go");
        await fs.promises.writeFile(filePath, code, "utf8");
        args = ["run", filePath];
        break;
      }
      case "rust": {
        const srcPath = path.join(tempDir, "main.rs");
        const binPath = path.join(
          tempDir,
          process.platform === "win32" ? "main.exe" : "main",
        );
        await fs.promises.writeFile(srcPath, code, "utf8");
        // Compile into tempDir first
        await execFileAsync(command, [srcPath, "-O", "-o", binPath], {
          cwd: tempDir,
          timeout: timeoutMs,
          env: buildMinimalEnv(),
          windowsHide: true,
          maxBuffer: maxOutputBytes,
        });
        command = binPath;
        args = [];
        break;
      }
      case "sql": {
        // Default to an ephemeral in-memory SQLite database (no persistent host DB)
        const sqlPath = path.join(tempDir, "query.sql");
        await fs.promises.writeFile(sqlPath, code, "utf8");
        args = [":memory:", `.read ${sqlPath.replace(/\\/g, "/")}`];
        break;
      }
    }

    return await new Promise<SandboxRunResult>((resolve) => {
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let truncated = false;
      let settled = false;
      let timedOut = false;
      let cancelled = false;

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];

      const child = spawn(command, args, {
        cwd: tempDir,
        env: buildMinimalEnv(),
        detached: process.platform !== "win32",
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const finish = (
        exitCode: number | null,
        signal: string | null,
        spawnError?: Error,
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeRuns.delete(runId);

        const stdout = Buffer.concat(stdoutChunks).toString("utf8");
        const stderr = spawnError
          ? `${Buffer.concat(stderrChunks).toString("utf8")}\n${spawnError.message}`.trim()
          : Buffer.concat(stderrChunks).toString("utf8");

        let baseKind: SandboxErrorKind = "none";
        if (cancelled) baseKind = "cancelled";
        else if (timedOut) baseKind = "timeout";
        else if (spawnError) baseKind = "io";

        const errorKind = classifyError(baseKind, stderr, exitCode);

        resolve({
          runId,
          accepted: true,
          exitCode,
          signal,
          stdout,
          stderr,
          truncated,
          durationMs: Date.now() - startedAt,
          errorKind,
          errorMessage:
            errorKind === "timeout"
              ? `Execution timed out after ${timeoutMs}ms.`
              : errorKind === "cancelled"
                ? "Execution cancelled by user."
                : spawnError?.message,
        });
      };

      const appendChunk = (
        target: Buffer[],
        currentBytes: number,
        chunk: Buffer,
      ): number => {
        if (currentBytes >= maxOutputBytes) {
          truncated = true;
          return currentBytes;
        }
        const remaining = maxOutputBytes - currentBytes;
        if (chunk.length > remaining) {
          target.push(chunk.subarray(0, remaining));
          truncated = true;
          return maxOutputBytes;
        }
        target.push(chunk);
        return currentBytes + chunk.length;
      };

      child.stdout?.on("data", (chunk: Buffer) => {
        stdoutBytes = appendChunk(stdoutChunks, stdoutBytes, chunk);
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        stderrBytes = appendChunk(stderrChunks, stderrBytes, chunk);
      });

      const timer = setTimeout(() => {
        timedOut = true;
        killProcessTree(child);
      }, timeoutMs);

      activeRuns.set(runId, {
        child,
        tempDir,
        cancel: () => {
          cancelled = true;
          killProcessTree(child);
        },
      });

      child.on("error", (err) => finish(null, null, err));
      child.on("close", (code, signal) => finish(code, signal));
    });
  } catch (err: any) {
    activeRuns.delete(runId);
    const stderr = err?.stderr
      ? String(err.stderr)
      : err?.message || String(err);
    const isTimeout = err?.killed && err?.signal === "SIGTERM";
    return {
      runId,
      accepted: true,
      exitCode: typeof err?.code === "number" ? err.code : 1,
      signal: err?.signal || null,
      stdout: err?.stdout ? String(err.stdout) : "",
      stderr,
      truncated: false,
      durationMs: Date.now() - startedAt,
      errorKind: isTimeout ? "timeout" : classifyError("code", stderr, 1),
      errorMessage: err?.message,
    };
  } finally {
    await fs.promises
      .rm(tempDir, { recursive: true, force: true })
      .catch(() => {});
  }
}
