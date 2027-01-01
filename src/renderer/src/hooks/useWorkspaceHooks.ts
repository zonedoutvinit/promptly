//src/renderer/src/hooks/useWorkspaceHooks.ts
import type {
  ArtifactVersion,
  NumberedDiffLine,
  SandboxLanguage,
  SandboxRunResult,
  SandboxToolchainInfo,
  UseWorkspaceSandboxParams,
} from "@renderer/types";
import {
  buildSandboxFixPrompt,
  runSandboxWithSelfCorrection,
} from "@renderer/utils/sandboxRetryLoop";
import { buildNumberedDiffLines } from "@renderer/utils/workspaceHelpers";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function useWorkspaceSandbox({
  sessionId,
  currentLanguage,
  isExecutable,
  isStreaming,
  hasLiveDraft,
  draftContent,
  onDraftContentChange,
  onCommitVersion,
  onOpenConsole,
  onRequestSandboxFix,
}: UseWorkspaceSandboxParams) {
  const [toolchains, setToolchains] = useState<Partial<
    Record<SandboxLanguage, SandboxToolchainInfo>
  > | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<SandboxRunResult | null>(null);
  const [autoFixEnabled, setAutoFixEnabled] = useState(false);
  const [retryStatus, setRetryStatus] = useState<string | null>(null);

  const retryAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.electronAPI
      ?.probeSandboxToolchains?.()
      .then((res) => !cancelled && res && setToolchains(res))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const toolchainInfo = isExecutable
    ? toolchains?.[currentLanguage as SandboxLanguage]
    : undefined;

  const handleRunSandbox = useCallback(async () => {
    if (!isExecutable || activeRunId || isStreaming || hasLiveDraft) return;
    const api = window.electronAPI;
    if (!api?.runSandboxCode) {
      setRunResult({
        runId: "local-err",
        accepted: false,
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: "Sandbox IPC is unavailable in this environment.",
        truncated: false,
        durationMs: 0,
        errorKind: "policy_blocked",
        errorMessage: "Sandbox IPC unavailable.",
      });
      onOpenConsole();
      return;
    }

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const controller = new AbortController();
    retryAbortRef.current = controller;
    setActiveRunId(runId);
    setRetryStatus(null);
    onOpenConsole();

    const sqlMode = currentLanguage === "sql" ? "sqlite-memory" : undefined;

    try {
      if (autoFixEnabled && onRequestSandboxFix) {
        const outcome = await runSandboxWithSelfCorrection({
          sessionId,
          language: currentLanguage,
          initialCode: draftContent,
          runIdPrefix: runId,
          maxRetries: 2,
          sqlMode,
          signal: controller.signal,
          executeRun: (req) => api.runSandboxCode!(req),
          onFixingStart: (attempt) =>
            setRetryStatus(`Auto-fixing (retry ${attempt}/2)...`),
          requestCodeFix: (args) =>
            onRequestSandboxFix(buildSandboxFixPrompt(args), args.signal),
          onAttemptComplete: (rec) => {
            setRunResult(rec.result);
            if (rec.attempt > 0 && rec.code !== draftContent) {
              onDraftContentChange(rec.code);
              onCommitVersion(
                rec.code,
                "assistant",
                rec.fixSummary || `Auto-fix ${rec.attempt}`,
              );
            }
          },
        });
        setRunResult(outcome.finalResult);
        setRetryStatus(
          outcome.ok
            ? `Passed after ${outcome.attempts.length} run(s)`
            : `Stopped: ${outcome.stoppedReason.replace(/_/g, " ")}`,
        );
      } else {
        setRunResult(
          await api.runSandboxCode({
            runId,
            sessionId,
            language: currentLanguage,
            code: draftContent,
            sqlMode,
          }),
        );
      }
    } finally {
      retryAbortRef.current = null;
      setActiveRunId(null);
    }
  }, [
    activeRunId,
    autoFixEnabled,
    currentLanguage,
    draftContent,
    hasLiveDraft,
    isExecutable,
    isStreaming,
    onCommitVersion,
    onDraftContentChange,
    onOpenConsole,
    onRequestSandboxFix,
    sessionId,
  ]);

  const handleCancelSandbox = useCallback(async () => {
    retryAbortRef.current?.abort();
    if (activeRunId) {
      await window.electronAPI?.cancelSandboxRun?.(activeRunId).catch(() => {});
    }
  }, [activeRunId]);

  return {
    toolchainInfo,
    activeRunId,
    runResult,
    autoFixEnabled,
    setAutoFixEnabled,
    retryStatus,
    handleRunSandbox,
    handleCancelSandbox,
  };
}

export function useWorkspaceDiff(
  showDiff: boolean,
  _artifactId: string | undefined,
  versions: ArtifactVersion[] | undefined,
  currentVersion: number | undefined,
  draftContent: string,
): NumberedDiffLine[] {
  return useMemo(() => {
    if (
      !showDiff ||
      !versions ||
      versions.length < 2 ||
      currentVersion === undefined
    ) {
      return [];
    }
    return buildNumberedDiffLines(versions, currentVersion, draftContent);
  }, [showDiff, versions, currentVersion, draftContent]);
}
