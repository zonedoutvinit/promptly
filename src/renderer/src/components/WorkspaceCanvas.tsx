// src/components/WorkspaceCanvas.tsx
import {
  ArtifactVersion,
  isHostExecutableLanguage,
  LANGUAGE_EXECUTION_MODE,
  LiveCanvasDraft,
  SandboxLanguage,
  SandboxRunResult,
  SandboxToolchainInfo,
  SelectionRange,
  WorkspaceCanvasProps,
  WorkspaceLanguage,
} from "@renderer/types";
import {
  buildSandboxFixPrompt,
  runSandboxWithSelfCorrection,
} from "@renderer/utils/sandboxRetryLoop";
import { computeLineDiff } from "@renderer/utils/streamSanitizers";
import { normalizeWorkspaceLanguage } from "@renderer/utils/workspaceHelpers";
import {
  Check,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  GitCompare,
  Play,
  Plus,
  Save,
  Square,
  Terminal,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";

const LANGUAGE_OPTIONS: [WorkspaceLanguage, string][] = [
  ["markdown", "Markdown (.md)"],
  ["python", "Python (.py)"],
  ["typescript", "TypeScript (.ts)"],
  ["tsx", "TSX (.tsx)"],
  ["javascript", "JavaScript (.js)"],
  ["jsx", "JSX (.jsx)"],
  ["html", "HTML (.html)"],
  ["css", "CSS (.css)"],
  ["json", "JSON (.json)"],
  ["sql", "SQL (.sql)"],
  ["bash", "Bash (.sh)"],
  ["rust", "Rust (.rs)"],
  ["go", "Go (.go)"],
];

const PREVIEWABLE_LANGUAGES = new Set<WorkspaceLanguage>([
  "html",
  "css",
  "markdown",
]);

const btnToggleClass = (active: boolean) =>
  `flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
    active
      ? "bg-theme-accent/15 border-theme-accent/40 text-theme-accent"
      : "bg-theme-panel border-theme-border text-theme-muted hover:text-theme-text"
  }`;

function buildPreviewSrcDoc(
  language: WorkspaceLanguage,
  content: string,
): string {
  if (language === "html") return content;
  if (language === "css") {
    return `<!doctype html><html><head><style>${content}</style></head><body><div class="preview-box">CSS Preview Surface</div></body></html>`;
  }
  const escaped = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html><html><head><style>body{font-family:system-ui,sans-serif;padding:16px;line-height:1.5;color:#e5e7eb;background:#111827;}pre{white-space:pre-wrap;word-break:break-word;}</style></head><body><pre>${escaped}</pre></body></html>`;
}

export const WorkspaceCanvas: React.FC<WorkspaceCanvasProps> = ({
  sessionId,
  artifacts,
  activeArtifactId,
  isStreaming = false,
  liveDraft,
  highlightedCitation = null,
  onClearHighlightedCitation,
  onSelectArtifact,
  onCreateArtifact,
  onUpdateArtifact,
  onDeleteArtifact,
  onSelectionChange,
  onCloseWorkspace,
  extraToolbarActions,
  onRequestSandboxFix,
}) => {
  const activeArtifact = useMemo(
    () =>
      artifacts.find((a) => a.id === activeArtifactId) || artifacts[0] || null,
    [artifacts, activeArtifactId],
  );

  // Keep the most recent streamed draft so the canvas doesn't flash empty
  // between finishing the code block and committing the artifact at stream end.
  const [retainedDraft, setRetainedDraft] = useState<LiveCanvasDraft | null>(
    null,
  );
  const [draftContent, setDraftContent] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [selection, setSelection] = useState<SelectionRange | null>(null);

  const [toolchains, setToolchains] = useState<Partial<
    Record<SandboxLanguage, SandboxToolchainInfo>
  > | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<SandboxRunResult | null>(null);
  const [outputTab, setOutputTab] = useState<"none" | "console" | "preview">(
    "none",
  );
  const [autoFixEnabled, setAutoFixEnabled] = useState(false);
  const [retryStatus, setRetryStatus] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editorScrollRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (liveDraft) setRetainedDraft(liveDraft);
    else if (activeArtifact) setRetainedDraft(null);
  }, [liveDraft, activeArtifact]);

  const effectiveDraft = liveDraft ?? retainedDraft;

  useEffect(() => {
    if (effectiveDraft) {
      setDraftContent(effectiveDraft.content);
      if (effectiveDraft.mode === "create" && effectiveDraft.title)
        setTitleInput(effectiveDraft.title);
      setIsDirty(false);
      setShowDiff(false);
      return;
    }
    setDraftContent(activeArtifact?.content ?? "");
    setTitleInput(activeArtifact?.title ?? "");
    setIsDirty(false);
    if (activeArtifact) {
      setSelection(null);
      onSelectionChange?.(null);
    }
  }, [
    effectiveDraft,
    activeArtifact?.id,
    activeArtifact?.content,
    activeArtifact?.currentVersion,
  ]);

  const currentLanguage = normalizeWorkspaceLanguage(
    activeArtifact?.language || effectiveDraft?.language || "markdown",
  );
  const executionMode = LANGUAGE_EXECUTION_MODE[currentLanguage];
  const isExecutable = isHostExecutableLanguage(currentLanguage);
  const supportsPreview = PREVIEWABLE_LANGUAGES.has(currentLanguage);
  const toolchainInfo = isExecutable
    ? toolchains?.[currentLanguage as SandboxLanguage]
    : undefined;

  const commitVersion = (
    content: string,
    source: ArtifactVersion["source"],
    summary: string,
  ) => {
    if (!activeArtifact) return;
    const nextVer = activeArtifact.versions.length + 1;
    onUpdateArtifact({
      ...activeArtifact,
      content,
      versions: [
        ...activeArtifact.versions,
        { version: nextVer, content, timestamp: Date.now(), source, summary },
      ],
      currentVersion: nextVer,
      updatedAt: Date.now(),
    });
  };

  const handleRunSandbox = async () => {
    if (!isExecutable || activeRunId || isStreaming || liveDraft) return;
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
      setOutputTab("console");
      return;
    }

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const controller = new AbortController();
    retryAbortRef.current = controller;
    setActiveRunId(runId);
    setRetryStatus(null);
    setOutputTab("console");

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
          onAttemptComplete: (rec: any) => {
            setRunResult(rec.result);
            if (rec.attempt > 0 && rec.code !== draftContent) {
              setDraftContent(rec.code);
              commitVersion(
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
  };

  const handleCancelSandbox = async () => {
    retryAbortRef.current?.abort();
    if (activeRunId)
      await window.electronAPI?.cancelSandboxRun?.(activeRunId).catch(() => {});
  };

  const citedRange = useMemo(() => {
    if (
      !highlightedCitation ||
      !activeArtifact ||
      highlightedCitation.artifactId !== activeArtifact.id ||
      !draftContent
    )
      return null;
    const needle = highlightedCitation.text.trim();
    if (!needle) return null;

    let idx = draftContent.indexOf(needle);
    let matchLen = needle.length;

    if (idx === -1) {
      // Fallback: match the first non-empty line of the chunk
      const firstLine = needle
        .split("\n")
        .map((l) => l.trim())
        .find(Boolean);
      if (firstLine) {
        idx = draftContent.indexOf(firstLine);
        matchLen = firstLine.length;
      }
    }

    if (idx === -1) return null;

    const startLine = draftContent.slice(0, idx).split("\n").length;
    const endLine =
      startLine +
      draftContent.slice(idx, idx + matchLen).split("\n").length -
      1;
    return { startLine, endLine, startChar: idx, endChar: idx + matchLen };
  }, [highlightedCitation, activeArtifact, draftContent]);

  // Scroll to and select the cited passage whenever a citation pill is clicked
  useEffect(() => {
    if (!highlightedCitation || !citedRange) return;
    setShowDiff(false);
    const frame = requestAnimationFrame(() => {
      editorScrollRef.current?.scrollTo({
        top: Math.max(0, (citedRange.startLine - 4) * 20),
        behavior: "smooth",
      });
      const el = textareaRef.current;
      if (el && !el.disabled) {
        el.focus();
        el.setSelectionRange(citedRange.startChar, citedRange.endChar);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [highlightedCitation?.nonce, citedRange]);

  const handleSelectText = () => {
    const el = textareaRef.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    if (start === end) {
      if (selection !== null) {
        setSelection(null);
        onSelectionChange?.(null);
      }
      return;
    }
    const selectedText = draftContent.slice(start, end);
    const startLine = draftContent.slice(0, start).split("\n").length;
    const nextSelection: SelectionRange = {
      startLine,
      endLine: startLine + selectedText.split("\n").length - 1,
      selectedText,
    };
    setSelection(nextSelection);
    onSelectionChange?.(nextSelection);
  };

  const handleTitleCommit = () => {
    setIsEditingTitle(false);
    const trimmed = titleInput.trim();
    if (!activeArtifact || !trimmed || trimmed === activeArtifact.title) {
      setTitleInput(activeArtifact?.title || "");
      return;
    }
    onUpdateArtifact({
      ...activeArtifact,
      title: trimmed,
      updatedAt: Date.now(),
    });
  };

  const diffLines = useMemo(() => {
    if (!showDiff || !activeArtifact || activeArtifact.versions.length < 2)
      return [];
    const idx = activeArtifact.versions.findIndex(
      (v) => v.version === activeArtifact.currentVersion,
    );
    const prev = activeArtifact.versions[idx > 0 ? idx - 1 : 0];

    let oldLine = 1;
    let newLine = 1;
    return computeLineDiff(prev.content, draftContent).map((line) => ({
      ...line,
      oldNum: line.type === "added" ? null : oldLine++,
      newNum: line.type === "removed" ? null : newLine++,
    }));
  }, [showDiff, activeArtifact, draftContent]);

  const lineCount = useMemo(
    () => draftContent.split("\n").length,
    [draftContent],
  );

  const footerStatus = activeRunId
    ? `Running ${currentLanguage} in sandbox...`
    : liveDraft
      ? liveDraft.mode === "create"
        ? `Streaming ${liveDraft.title || "new artifact"}...`
        : "Streaming live edits..."
      : retainedDraft && isStreaming
        ? "Finalizing workspace file..."
        : isStreaming
          ? "Model updating workspace..."
          : isDirty
            ? "Unsaved local edits"
            : activeArtifact
              ? `Synced (v${activeArtifact.currentVersion})`
              : "Draft ready";

  const selectClass =
    "bg-theme-panel text-[11px] font-mono px-2 py-0.5 rounded-md border border-theme-border outline-none cursor-pointer disabled:opacity-60";

  const btnBase =
    "flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

  const toggleTab = (tab: "console" | "preview") =>
    setOutputTab((p) => (p === tab ? "none" : tab));

  const handleCopy = async () => {
    if (!draftContent) return;
    await navigator.clipboard.writeText(draftContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const modeLabel =
    executionMode === "executable"
      ? toolchainInfo?.available === false
        ? "Missing CLI"
        : "Host-Run"
      : executionMode === "previewable"
        ? "Previewable"
        : "No Runner";

  const modeTitle =
    toolchainInfo?.reason ||
    (toolchainInfo?.available
      ? `${toolchainInfo.command} (${toolchainInfo.version || "ready"})`
      : undefined);

  return (
    <div className="flex flex-col h-full w-full bg-theme-bg text-theme-text border-l border-theme-border select-none">
      {/* Top Tab Bar */}
      <div className="flex items-center justify-between px-2 py-1.5 bg-theme-panel/60 border-b border-theme-border gap-2">
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-1">
          {artifacts.map((art) => {
            const isActive = art.id === activeArtifact?.id;
            return (
              <div
                key={art.id}
                onClick={() => onSelectArtifact(art.id)}
                className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono cursor-pointer transition-all shrink-0 ${
                  isActive
                    ? "bg-theme-bg text-theme-accent border border-theme-border font-semibold shadow-2xs"
                    : "text-theme-muted hover:text-theme-text hover:bg-theme-panel"
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <span className="truncate max-w-32.5">{art.title}</span>
                {isActive && isDirty && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400"
                    title="Unsaved local edits"
                  />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteArtifact(art.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 hover:text-red-400 text-theme-muted ml-0.5 cursor-pointer"
                  title="Close file"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() =>
              onCreateArtifact(
                `scratchpad-${artifacts.length + 1}.md`,
                "markdown",
                "",
              )
            }
            className="flex items-center gap-1 px-2 py-1 text-xs font-mono text-theme-muted hover:text-theme-text hover:bg-theme-panel rounded-lg transition-colors shrink-0 cursor-pointer"
            title="New blank workspace file"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onCloseWorkspace}
          className="p-1.5 text-theme-muted hover:text-theme-text hover:bg-theme-panel rounded-lg transition-colors cursor-pointer"
          title="Collapse workspace pane"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Empty State */}
      {!(activeArtifact || effectiveDraft) ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-theme-muted">
          <Columns2 className="w-8 h-8 text-theme-accent/60 mb-3" />
          <p className="text-sm font-semibold text-theme-text mb-1">
            Canvas Workspace Ready
          </p>
          <p className="text-xs max-w-xs mb-4 leading-relaxed">
            Create a blank file to draft notes or code independently, or send a
            prompt while Workspace Mode is active.
          </p>
          <button
            type="button"
            onClick={() => onCreateArtifact("untitled.md", "markdown", "")}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-medium bg-theme-accent text-theme-bg hover:bg-theme-accent-hover rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Blank File</span>
          </button>
        </div>
      ) : (
        <>
          {/* Secondary Action & Metadata Toolbar */}
          <div className="flex items-center justify-between px-3 py-2 bg-theme-panel/30 border-b border-theme-border text-xs gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {isEditingTitle && activeArtifact ? (
                <input
                  autoFocus
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onBlur={handleTitleCommit}
                  onKeyDown={(e) => e.key === "Enter" && handleTitleCommit()}
                  className="bg-theme-panel text-theme-text px-2 py-0.5 rounded-md border border-theme-accent outline-none text-xs font-mono"
                />
              ) : (
                <span
                  onDoubleClick={() =>
                    activeArtifact && setIsEditingTitle(true)
                  }
                  className="font-mono font-semibold text-theme-text cursor-pointer hover:text-theme-accent transition-colors"
                  title={
                    activeArtifact ? "Double-click to rename" : "Drafting file"
                  }
                >
                  {activeArtifact?.title || effectiveDraft?.title || "untitled"}
                </span>
              )}

              <select
                value={currentLanguage}
                disabled={!activeArtifact || Boolean(liveDraft)}
                onChange={(e) =>
                  activeArtifact &&
                  onUpdateArtifact({
                    ...activeArtifact,
                    language: e.target.value as WorkspaceLanguage,
                    updatedAt: Date.now(),
                  })
                }
                className={`${selectClass} text-theme-muted hover:text-theme-text`}
              >
                {LANGUAGE_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val} className="bg-theme-bg">
                    {label}
                  </option>
                ))}
              </select>

              <span
                className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-theme-border text-theme-muted"
                title={modeTitle}
              >
                {modeLabel}
              </span>

              {activeArtifact && activeArtifact.versions.length > 0 && (
                <select
                  value={activeArtifact.currentVersion}
                  onChange={(e) => {
                    const v = activeArtifact.versions.find(
                      (ver) => ver.version === Number(e.target.value),
                    );
                    if (v)
                      onUpdateArtifact({
                        ...activeArtifact,
                        content: v.content,
                        currentVersion: v.version,
                        updatedAt: Date.now(),
                      });
                  }}
                  className={`${selectClass} text-theme-accent`}
                  title="Switch version snapshot"
                >
                  {activeArtifact.versions.map((v) => (
                    <option
                      key={v.version}
                      value={v.version}
                      className="bg-theme-bg"
                    >
                      v{v.version} ({v.source})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {extraToolbarActions}

              {isExecutable && (
                <button
                  type="button"
                  onClick={activeRunId ? handleCancelSandbox : handleRunSandbox}
                  disabled={
                    !activeRunId &&
                    (isStreaming ||
                      Boolean(liveDraft) ||
                      toolchainInfo?.available === false)
                  }
                  title={
                    !activeRunId
                      ? toolchainInfo?.available === false
                        ? toolchainInfo.reason || "Toolchain unavailable"
                        : "Run on host sandbox"
                      : undefined
                  }
                  className={`${btnBase} font-medium ${activeRunId ? "bg-red-600 hover:bg-red-500 text-white" : "bg-theme-accent hover:bg-theme-accent-hover text-theme-bg"}`}
                >
                  {activeRunId ? (
                    <Square className="w-3 h-3" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  <span>{activeRunId ? "Stop" : "Run"}</span>
                </button>
              )}

              {isExecutable && onRequestSandboxFix && (
                <button
                  type="button"
                  onClick={() => setAutoFixEnabled((p) => !p)}
                  title="Automatically retry code errors up to 2 times"
                  className={`${btnBase} border ${
                    autoFixEnabled
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-theme-panel border-theme-border text-theme-muted hover:text-theme-text"
                  }`}
                >
                  Auto-Fix
                </button>
              )}

              {supportsPreview && (
                <button
                  type="button"
                  onClick={() => toggleTab("preview")}
                  className={btnToggleClass(outputTab === "preview")}
                >
                  <Eye className="w-3 h-3" />
                  <span>Preview</span>
                </button>
              )}

              {runResult && (
                <button
                  type="button"
                  onClick={() => toggleTab("console")}
                  className={btnToggleClass(outputTab === "console")}
                >
                  <Terminal className="w-3 h-3" />
                  <span>Console</span>
                </button>
              )}

              {activeArtifact && activeArtifact.versions.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowDiff((p) => !p)}
                  className={btnToggleClass(showDiff)}
                >
                  <GitCompare className="w-3 h-3" />
                  <span>{showDiff ? "Editor" : "Diff"}</span>
                </button>
              )}

              {activeArtifact && isDirty && (
                <button
                  type="button"
                  onClick={() => {
                    commitVersion(draftContent, "user", "Manual edit");
                    setIsDirty(false);
                  }}
                  className={`${btnBase} font-medium bg-emerald-600 hover:bg-emerald-500 text-white`}
                >
                  <Save className="w-3 h-3" />
                  <span>Save v{activeArtifact.versions.length + 1}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopy}
                className={`${btnBase} bg-theme-panel hover:bg-theme-border/40 border border-theme-border text-theme-muted hover:text-theme-text`}
              >
                {copied ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>

          {/* Citation & Selection Focus Banners */}
          {!showDiff &&
            highlightedCitation &&
            activeArtifact?.id === highlightedCitation.artifactId && (
              <div className="flex items-center justify-between px-3 py-1 bg-theme-accent/15 border-b border-theme-accent/30 text-[11px] font-mono text-theme-accent">
                <span>
                  Cited [cite: {highlightedCitation.citationIndex}]
                  {citedRange
                    ? ` · Lines ${citedRange.startLine}–${citedRange.endLine}`
                    : ""}{" "}
                  · Match {(highlightedCitation.score * 100).toFixed(0)}%
                </span>
                <button
                  type="button"
                  onClick={() => onClearHighlightedCitation?.()}
                  className="hover:underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

          {!showDiff && selection && (
            <div className="flex items-center justify-between px-3 py-1 bg-theme-accent/10 border-b border-theme-accent/25 text-[11px] font-mono text-theme-accent">
              <span>
                Target focus: Lines {selection.startLine}–{selection.endLine}{" "}
                selected
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelection(null);
                  onSelectionChange?.(null);
                }}
                className="hover:underline cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}

          {/* Main Editor or Diff Body */}
          <div
            ref={editorScrollRef}
            className="flex-1 min-h-0 relative overflow-auto font-mono text-xs select-text"
          >
            {showDiff ? (
              <div className="py-3 font-mono text-xs">
                {diffLines.map((line, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start leading-5 ${
                      line.type === "added"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : line.type === "removed"
                          ? "bg-red-500/15 text-red-400 opacity-80"
                          : "text-theme-muted"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-9 px-1.5 text-right text-theme-muted/50 select-none shrink-0 border-r border-theme-border/40"
                    >
                      {line.oldNum ?? ""}
                    </span>
                    <span
                      aria-hidden="true"
                      className="w-9 px-1.5 text-right text-theme-muted/50 select-none shrink-0 border-r border-theme-border/60"
                    >
                      {line.newNum ?? ""}
                    </span>
                    <span
                      className={`flex-1 px-2 whitespace-pre-wrap wrap-break-word ${
                        line.type === "added"
                          ? "border-l-2 border-emerald-500"
                          : line.type === "removed"
                            ? "border-l-2 border-red-500 line-through"
                            : ""
                      }`}
                    >
                      <span className="inline-block w-4 select-none opacity-60">
                        {line.type === "added"
                          ? "+"
                          : line.type === "removed"
                            ? "-"
                            : " "}
                      </span>
                      {line.text || " "}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex min-h-full items-start">
                <div
                  aria-hidden="true"
                  className="py-3 px-2.5 text-right text-theme-muted/50 bg-theme-panel/20 border-r border-theme-border/60 select-none shrink-0"
                >
                  {Array.from({ length: lineCount }, (_, idx) => {
                    const n = idx + 1;
                    const isCited =
                      citedRange !== null &&
                      n >= citedRange.startLine &&
                      n <= citedRange.endLine;
                    return (
                      <div
                        key={n}
                        className={`leading-5 px-1 rounded-xs transition-colors ${isCited ? "bg-theme-accent/25 text-theme-accent font-bold" : ""}`}
                      >
                        {n}
                      </div>
                    );
                  })}
                </div>

                <textarea
                  ref={textareaRef}
                  value={draftContent}
                  onChange={(e) => {
                    setDraftContent(e.target.value);
                    setIsDirty(
                      Boolean(
                        activeArtifact &&
                        e.target.value !== activeArtifact.content,
                      ),
                    );
                  }}
                  onSelect={handleSelectText}
                  onKeyUp={handleSelectText}
                  disabled={
                    isStreaming || Boolean(liveDraft) || Boolean(activeRunId)
                  }
                  spellCheck={false}
                  rows={Math.max(lineCount, 1)}
                  style={{ height: `${Math.max(lineCount, 1) * 20 + 24}px` }}
                  placeholder="Write or paste content here, or ask Gemma in Workspace Mode..."
                  className="flex-1 min-w-0 p-3 bg-transparent text-theme-text placeholder-theme-muted/50 outline-none resize-none leading-5 whitespace-pre overflow-hidden"
                />
              </div>
            )}
          </div>

          {/* Output / Preview Drawer */}
          {((outputTab === "console" && runResult) ||
            (outputTab === "preview" && supportsPreview)) && (
            <div
              className={`${outputTab === "console" ? "h-48 bg-theme-panel/50" : "h-56 bg-theme-panel/40"} shrink-0 border-t border-theme-border flex flex-col font-mono text-xs`}
            >
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-theme-border text-[11px]">
                {outputTab === "console" && runResult ? (
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        runResult.errorKind === "none"
                          ? "text-emerald-400 font-semibold"
                          : "text-amber-400 font-semibold"
                      }
                    >
                      {runResult.errorKind === "none"
                        ? `Exit ${runResult.exitCode ?? 0}`
                        : runResult.errorKind}
                    </span>
                    <span className="text-theme-muted">
                      {runResult.durationMs}ms
                      {runResult.truncated ? " · truncated" : ""}
                    </span>
                    {retryStatus && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px]">
                        {retryStatus}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-theme-muted">
                    Sandboxed Preview ({currentLanguage})
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setOutputTab("none")}
                  className="text-theme-muted hover:text-theme-text cursor-pointer"
                >
                  Close
                </button>
              </div>

              {outputTab === "console" && runResult ? (
                <div className="flex-1 overflow-auto p-3 space-y-2 select-text">
                  {runResult.errorMessage && (
                    <p className="text-amber-300 whitespace-pre-wrap">
                      {runResult.errorMessage}
                    </p>
                  )}
                  {runResult.stdout && (
                    <pre className="text-theme-text whitespace-pre-wrap">
                      {runResult.stdout}
                    </pre>
                  )}
                  {runResult.stderr && (
                    <pre className="text-red-400 whitespace-pre-wrap">
                      {runResult.stderr}
                    </pre>
                  )}
                  {!runResult.stdout &&
                    !runResult.stderr &&
                    !runResult.errorMessage && (
                      <span className="text-theme-muted">(No output)</span>
                    )}
                </div>
              ) : (
                <iframe
                  title="Workspace Preview"
                  sandbox=""
                  srcDoc={buildPreviewSrcDoc(currentLanguage, draftContent)}
                  className="flex-1 w-full bg-white"
                />
              )}
            </div>
          )}

          {/* Footer Status Bar */}
          <div className="flex items-center justify-between px-3 py-1 bg-theme-panel/40 border-t border-b border-theme-border text-[11px] font-mono text-theme-muted">
            <span>
              {lineCount} lines · {draftContent.length} chars
            </span>
            <span>{footerStatus}</span>
          </div>
        </>
      )}
    </div>
  );
};
