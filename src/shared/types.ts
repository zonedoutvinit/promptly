//src/shared/types.ts
export type SandboxLanguage =
  "python" | "javascript" | "typescript" | "rust" | "go" | "sql";

export type SandboxExecutionMode =
  "executable" | "non-executable" | "previewable";

export type SandboxErrorKind =
  | "none"
  | "code"
  | "toolchain_missing"
  | "timeout"
  | "cancelled"
  | "policy_blocked"
  | "io";

export interface SandboxToolchainInfo {
  language: SandboxLanguage;
  available: boolean;
  command: string;
  version?: string;
  reason?: string;
}

export interface SandboxRunRequest {
  runId: string;
  sessionId: string;
  language: string;
  code: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  sqlMode?: "sqlite-memory";
}

export interface SandboxRunResult {
  runId: string;
  accepted: boolean;
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  durationMs: number;
  errorKind: SandboxErrorKind;
  errorMessage?: string;
}

export interface SystemOcrPayload {
  bytes: Uint8Array;
  mimeType?: string;
}

export interface SystemOcrResult {
  text: string;
  confidence?: number;
  note?: string;
}

export interface AudioTranscribePayload {
  bytes: Uint8Array;
  mimeType?: string;
  fileName?: string;
}

export interface AudioTranscribeResult {
  text: string;
  confidence?: number;
  note?: string;
}

export interface SandboxRetryAttempt {
  attempt: number;
  code: string;
  result: SandboxRunResult;
  fixSummary?: string;
}

export interface SandboxRetryOutcome {
  ok: boolean;
  attempts: SandboxRetryAttempt[];
  finalCode: string;
  finalResult: SandboxRunResult;
  stoppedReason:
    | "succeeded"
    | "max_retries_exhausted"
    | "non_retryable_error"
    | "cancelled"
    | "missing_fixer";
}

export interface ElectronAPI {
  search: (query: string) => Promise<string>;
  encrypt: (text: string) => Promise<string>;
  decrypt: (cipherText: string) => Promise<string>;
  ocrSystem?: (payload: SystemOcrPayload) => Promise<SystemOcrResult>;
  transcribeAudio?: (
    payload: AudioTranscribePayload,
  ) => Promise<AudioTranscribeResult>;
  probeSandboxToolchains?: () => Promise<
    Record<SandboxLanguage, SandboxToolchainInfo>
  >;
  runSandboxCode?: (request: SandboxRunRequest) => Promise<SandboxRunResult>;
  cancelSandboxRun?: (runId: string) => Promise<boolean>;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
