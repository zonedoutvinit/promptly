// src/components/WorkspaceCanvas.tsx
import {
  useWorkspaceDiff,
  useWorkspaceSandbox,
} from "@renderer/hooks/useWorkspaceHooks";
import {
  ArtifactVersion,
  isHostExecutableLanguage,
  LANGUAGE_EXECUTION_MODE,
  LiveCanvasDraft,
  SelectionRange,
  WorkspaceCanvasProps,
  WorkspaceLanguage,
} from "@renderer/types";
import {
  computeCitedRange,
  normalizeWorkspaceLanguage,
  PREVIEWABLE_WORKSPACE_LANGUAGES,
} from "@renderer/utils/workspaceHelpers";
import { Columns2, Plus } from "lucide-react";
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { WorkspaceEditorPane } from "./WorkspaceEditorPane";
import { WorkspaceOutputDrawer } from "./WorkspaceOutputDrawer";
import { WorkspaceTabBar } from "./WorkspaceTabBar";
import { WorkspaceToolbar } from "./WorkspaceToolbar";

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
  const [outputTab, setOutputTab] = useState<"none" | "console" | "preview">(
    "none",
  );

  const [isSwitchingVersion, startVersionTransition] = useTransition();
  const deferredDraftContent = useDeferredValue(draftContent);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editorScrollRef = useRef<HTMLDivElement | null>(null);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const prevArtifactIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (liveDraft) {
      setRetainedDraft((prev) => (prev === liveDraft ? prev : liveDraft));
    } else if (activeArtifact) {
      setRetainedDraft((prev) => (prev === null ? prev : null));
    }
  }, [liveDraft, activeArtifact?.id]);

  const effectiveDraft = liveDraft ?? retainedDraft;

  const activeArtifactIdVal = activeArtifact?.id;
  const activeArtifactContent = activeArtifact?.content;
  const activeArtifactVersion = activeArtifact?.currentVersion;
  const activeArtifactTitle = activeArtifact?.title;

  useEffect(() => {
    if (effectiveDraft) {
      setDraftContent(effectiveDraft.content);
      if (effectiveDraft.mode === "create" && effectiveDraft.title) {
        setTitleInput(effectiveDraft.title);
      }
      setIsDirty(false);
      setShowDiff(false);
      return;
    }
    setDraftContent(activeArtifactContent ?? "");
    setTitleInput(activeArtifactTitle ?? "");
    setIsDirty(false);

    if (
      activeArtifactIdVal &&
      prevArtifactIdRef.current !== activeArtifactIdVal
    ) {
      prevArtifactIdRef.current = activeArtifactIdVal;
      setSelection(null);
      onSelectionChangeRef.current?.(null);
    }
  }, [
    effectiveDraft,
    activeArtifactIdVal,
    activeArtifactContent,
    activeArtifactVersion,
    activeArtifactTitle,
  ]);

  const currentLanguage = normalizeWorkspaceLanguage(
    activeArtifact?.language || effectiveDraft?.language || "markdown",
  );
  const executionMode = LANGUAGE_EXECUTION_MODE[currentLanguage];
  const isExecutable = isHostExecutableLanguage(currentLanguage);
  const supportsPreview = PREVIEWABLE_WORKSPACE_LANGUAGES.has(currentLanguage);

  const commitVersion = useCallback(
    (content: string, source: ArtifactVersion["source"], summary: string) => {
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
    },
    [activeArtifact, onUpdateArtifact],
  );

  const openConsole = useCallback(() => setOutputTab("console"), []);

  const {
    toolchainInfo,
    activeRunId,
    runResult,
    autoFixEnabled,
    setAutoFixEnabled,
    retryStatus,
    handleRunSandbox,
    handleCancelSandbox,
  } = useWorkspaceSandbox({
    sessionId,
    currentLanguage,
    isExecutable,
    isStreaming,
    hasLiveDraft: Boolean(liveDraft),
    draftContent,
    onDraftContentChange: setDraftContent,
    onCommitVersion: commitVersion,
    onOpenConsole: openConsole,
    onRequestSandboxFix,
  });

  const diffLines = useWorkspaceDiff(
    showDiff,
    activeArtifact?.id,
    activeArtifact?.versions,
    activeArtifact?.currentVersion,
    draftContent,
  );

  const citedRange = useMemo(
    () =>
      computeCitedRange(draftContent, highlightedCitation, activeArtifact?.id),
    [draftContent, highlightedCitation, activeArtifact?.id],
  );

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
  }, [highlightedCitation, citedRange]);

  const handleSelectText = () => {
    const el = textareaRef.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    if (start === end) {
      if (selection !== null) {
        setSelection(null);
        onSelectionChangeRef.current?.(null);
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
    onSelectionChangeRef.current?.(nextSelection);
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

  const handleVersionChange = (nextVerNum: number) => {
    if (!activeArtifact) return;
    const v = activeArtifact.versions.find((ver) => ver.version === nextVerNum);
    if (!v) return;
    startVersionTransition(() => {
      setDraftContent(v.content);
      setIsDirty(false);
      setShowDiff(false);
      onUpdateArtifact({
        ...activeArtifact,
        content: v.content,
        currentVersion: v.version,
      });
    });
  };

  const lineCount = useMemo(
    () => draftContent.split("\n").length,
    [draftContent],
  );

  const footerStatus = activeRunId
    ? `Running ${currentLanguage} in sandbox...`
    : isSwitchingVersion
      ? "Switching version..."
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

  const handleCopy = async () => {
    if (!draftContent) return;
    await navigator.clipboard.writeText(draftContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const activeCitationBanner =
    highlightedCitation && activeArtifact?.id === highlightedCitation.artifactId
      ? highlightedCitation
      : null;

  return (
    <div className="flex flex-col h-full w-full bg-theme-bg text-theme-text border-l border-theme-border select-none">
      <WorkspaceTabBar
        artifacts={artifacts}
        activeArtifactId={activeArtifact?.id}
        isDirty={isDirty}
        onSelectArtifact={onSelectArtifact}
        onDeleteArtifact={onDeleteArtifact}
        onCreateBlankFile={() =>
          onCreateArtifact(
            `scratchpad-${artifacts.length + 1}.md`,
            "markdown",
            "",
          )
        }
        onCloseWorkspace={onCloseWorkspace}
      />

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
          <WorkspaceToolbar
            activeArtifact={activeArtifact}
            effectiveDraft={effectiveDraft}
            isStreaming={isStreaming || Boolean(liveDraft)}
            isDirty={isDirty}
            showDiff={showDiff}
            copied={copied}
            isEditingTitle={isEditingTitle}
            titleInput={titleInput}
            currentLanguage={currentLanguage}
            modeLabel={modeLabel}
            modeTitle={modeTitle}
            isExecutable={isExecutable}
            hasFixHandler={Boolean(onRequestSandboxFix)}
            autoFixEnabled={autoFixEnabled}
            supportsPreview={supportsPreview}
            hasRunResult={Boolean(runResult)}
            outputTab={outputTab}
            activeRunId={activeRunId}
            toolchainInfo={toolchainInfo}
            extraToolbarActions={extraToolbarActions}
            onStartEditTitle={() => setIsEditingTitle(true)}
            onTitleInputChange={setTitleInput}
            onTitleCommit={handleTitleCommit}
            onLanguageChange={(lang: WorkspaceLanguage) =>
              activeArtifact &&
              onUpdateArtifact({
                ...activeArtifact,
                language: lang,
                updatedAt: Date.now(),
              })
            }
            onVersionChange={handleVersionChange}
            onRunOrStop={activeRunId ? handleCancelSandbox : handleRunSandbox}
            onToggleAutoFix={() => setAutoFixEnabled((p) => !p)}
            onToggleTab={(tab) =>
              setOutputTab((p) => (p === tab ? "none" : tab))
            }
            onToggleDiff={() => setShowDiff((p) => !p)}
            onSaveVersion={() => {
              commitVersion(draftContent, "user", "Manual edit");
              setIsDirty(false);
            }}
            onCopy={handleCopy}
          />

          <WorkspaceEditorPane
            editorScrollRef={editorScrollRef}
            textareaRef={textareaRef}
            showDiff={showDiff}
            diffLines={diffLines}
            lineCount={lineCount}
            draftContent={draftContent}
            citedRange={citedRange}
            disabled={isStreaming || Boolean(liveDraft) || Boolean(activeRunId)}
            highlightedCitation={activeCitationBanner}
            selection={selection}
            onClearHighlightedCitation={onClearHighlightedCitation}
            onClearSelection={() => {
              setSelection(null);
              onSelectionChangeRef.current?.(null);
            }}
            onDraftChange={(val) => {
              setDraftContent(val);
              setIsDirty(
                Boolean(activeArtifact && val !== activeArtifact.content),
              );
            }}
            onSelectText={handleSelectText}
          />

          {outputTab !== "none" && (
            <WorkspaceOutputDrawer
              outputTab={outputTab}
              currentLanguage={currentLanguage}
              content={deferredDraftContent}
              supportsPreview={supportsPreview}
              runResult={runResult}
              retryStatus={retryStatus}
              onClose={() => setOutputTab("none")}
            />
          )}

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
