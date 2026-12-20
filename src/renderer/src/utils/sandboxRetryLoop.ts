//src/renderer/src/utils/sandboxRetryLoop.ts
import type {
  EngineSettings,
  ProviderType,
  SandboxRetryAttempt,
  SandboxRetryOutcome,
  SandboxRunRequest,
  SandboxRunResult,
} from "@renderer/types";

export interface SandboxRetryOptions {
  sessionId: string;
  language: string;
  initialCode: string;
  runIdPrefix: string;
  maxRetries?: number; // retries AFTER the initial run (default 2 => up to 3 runs)
  timeoutMs?: number;
  sqlMode?: "sqlite-memory";
  ragContextSnippet?: string;
  signal?: AbortSignal;
  executeRun: (request: SandboxRunRequest) => Promise<SandboxRunResult>;
  requestCodeFix: (params: {
    attempt: number;
    maxRetries: number;
    language: string;
    code: string;
    result: SandboxRunResult;
    ragContextSnippet?: string;
    signal?: AbortSignal;
  }) => Promise<string | null>;
  onAttemptComplete?: (attempt: SandboxRetryAttempt) => void;
  onFixingStart?: (attempt: number, result: SandboxRunResult) => void;
}

export function isRetryableSandboxError(result: SandboxRunResult): boolean {
  if (!result.accepted) return false;
  if (result.errorKind === "none" && result.exitCode === 0) return false;
  return result.errorKind === "code";
}

export function buildSandboxFixPrompt(params: {
  attempt: number;
  maxRetries: number;
  language: string;
  code: string;
  result: SandboxRunResult;
  ragContextSnippet?: string;
}): string {
  const { attempt, maxRetries, language, code, result, ragContextSnippet } =
    params;

  const sections = [
    `Fix this ${language} code so it runs cleanly in the sandbox (retry ${attempt}/${maxRetries}).`,
    `Exit code: ${result.exitCode ?? "null"} | Duration: ${result.durationMs}ms | Error kind: ${result.errorKind}`,
    result.stderr.trim()
      ? `STDERR:\n\`\`\`\n${result.stderr.trim()}\n\`\`\``
      : "",
    result.stdout.trim()
      ? `STDOUT:\n\`\`\`\n${result.stdout.trim()}\n\`\`\``
      : "",
    ragContextSnippet?.trim()
      ? `Relevant RAG/Workspace context:\n${ragContextSnippet.trim()}`
      : "",
    `Current code:\n\`\`\`${language}\n${code}\n\`\`\``,
    "Return ONLY the corrected complete file contents (no commentary, and ensure any entry-point or test call is invoked at top level if output is expected).",
  ].filter(Boolean);

  return sections.join("\n\n");
}

export async function runSandboxWithSelfCorrection(
  options: SandboxRetryOptions,
): Promise<SandboxRetryOutcome> {
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const attempts: SandboxRetryAttempt[] = [];

  let currentCode = options.initialCode;
  let currentResult = await options.executeRun({
    runId: `${options.runIdPrefix}-a0`,
    sessionId: options.sessionId,
    language: options.language,
    code: currentCode,
    timeoutMs: options.timeoutMs,
    sqlMode: options.sqlMode,
  });

  const firstAttempt: SandboxRetryAttempt = {
    attempt: 0,
    code: currentCode,
    result: currentResult,
  };
  attempts.push(firstAttempt);
  options.onAttemptComplete?.(firstAttempt);

  if (
    currentResult.accepted &&
    currentResult.errorKind === "none" &&
    currentResult.exitCode === 0
  ) {
    return {
      ok: true,
      attempts,
      finalCode: currentCode,
      finalResult: currentResult,
      stoppedReason: "succeeded",
    };
  }

  if (!isRetryableSandboxError(currentResult)) {
    return {
      ok: false,
      attempts,
      finalCode: currentCode,
      finalResult: currentResult,
      stoppedReason:
        currentResult.errorKind === "cancelled"
          ? "cancelled"
          : "non_retryable_error",
    };
  }

  for (let retryIdx = 1; retryIdx <= maxRetries; retryIdx++) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        attempts,
        finalCode: currentCode,
        finalResult: currentResult,
        stoppedReason: "cancelled",
      };
    }

    options.onFixingStart?.(retryIdx, currentResult);

    const nextCode = await options.requestCodeFix({
      attempt: retryIdx,
      maxRetries,
      language: options.language,
      code: currentCode,
      result: currentResult,
      ragContextSnippet: options.ragContextSnippet,
      signal: options.signal,
    });

    if (options.signal?.aborted) {
      return {
        ok: false,
        attempts,
        finalCode: currentCode,
        finalResult: currentResult,
        stoppedReason: "cancelled",
      };
    }

    if (!nextCode || !nextCode.trim()) {
      return {
        ok: false,
        attempts,
        finalCode: currentCode,
        finalResult: currentResult,
        stoppedReason: "missing_fixer",
      };
    }

    currentCode = nextCode;
    currentResult = await options.executeRun({
      runId: `${options.runIdPrefix}-a${retryIdx}`,
      sessionId: options.sessionId,
      language: options.language,
      code: currentCode,
      timeoutMs: options.timeoutMs,
      sqlMode: options.sqlMode,
    });

    const attemptRecord: SandboxRetryAttempt = {
      attempt: retryIdx,
      code: currentCode,
      result: currentResult,
      fixSummary: `Auto-fix attempt ${retryIdx}`,
    };
    attempts.push(attemptRecord);
    options.onAttemptComplete?.(attemptRecord);

    if (
      currentResult.accepted &&
      currentResult.errorKind === "none" &&
      currentResult.exitCode === 0
    ) {
      return {
        ok: true,
        attempts,
        finalCode: currentCode,
        finalResult: currentResult,
        stoppedReason: "succeeded",
      };
    }

    if (!isRetryableSandboxError(currentResult)) {
      return {
        ok: false,
        attempts,
        finalCode: currentCode,
        finalResult: currentResult,
        stoppedReason:
          currentResult.errorKind === "cancelled"
            ? "cancelled"
            : "non_retryable_error",
      };
    }
  }

  return {
    ok: false,
    attempts,
    finalCode: currentCode,
    finalResult: currentResult,
    stoppedReason: "max_retries_exhausted",
  };
}

export const ENGINE_SETTINGS_STORAGE_KEY = "promptly_engine_settings";

export function loadPersistedEngineSettings(): EngineSettings | null {
  try {
    const raw = localStorage.getItem(ENGINE_SETTINGS_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as EngineSettings;
  } catch {
    return null;
  }
}

export async function requestSilentProviderFix(params: {
  provider: ProviderType;
  baseUrl: string;
  model?: string;
  apiKey?: string;
  prompt: string;
  signal?: AbortSignal;
}): Promise<string | null> {
  const base = params.baseUrl.replace(/\/+$/, "");
  const systemPrompt =
    "You are a code repair assistant. Return ONLY the corrected complete file contents with no explanation.";

  if (params.provider === "ollama") {
    const res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: params.signal,
      body: JSON.stringify({
        model: params.model || "llama3.2",
        stream: false,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: params.prompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content ?? null;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers,
    signal: params.signal,
    body: JSON.stringify({
      model: params.model || "default",
      stream: false,
      temperature: 0.1,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: params.prompt },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? null;
}
