//src/renderer/src/components/WorkspaceToolbar.tsx
import type { WorkspaceLanguage, WorkspaceToolbarProps } from "@renderer/types";
import { WORKSPACE_LANGUAGE_OPTIONS } from "@renderer/utils/workspaceHelpers";
import {
  Check,
  Copy,
  Eye,
  GitCompare,
  Play,
  Save,
  Square,
  Terminal,
} from "lucide-react";
import React from "react";

const selectClass =
  "bg-theme-panel text-[11px] font-mono px-2 py-0.5 rounded-md border border-theme-border outline-none cursor-pointer disabled:opacity-60";

const btnBase =
  "flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

const btnToggleClass = (active: boolean) =>
  `flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
    active
      ? "bg-theme-accent/15 border-theme-accent/40 text-theme-accent"
      : "bg-theme-panel border-theme-border text-theme-muted hover:text-theme-text"
  }`;

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  activeArtifact,
  effectiveDraft,
  isStreaming,
  isDirty,
  showDiff,
  copied,
  isEditingTitle,
  titleInput,
  currentLanguage,
  modeLabel,
  modeTitle,
  isExecutable,
  hasFixHandler,
  autoFixEnabled,
  supportsPreview,
  hasRunResult,
  outputTab,
  activeRunId,
  toolchainInfo,
  extraToolbarActions,
  onStartEditTitle,
  onTitleInputChange,
  onTitleCommit,
  onLanguageChange,
  onVersionChange,
  onRunOrStop,
  onToggleAutoFix,
  onToggleTab,
  onToggleDiff,
  onSaveVersion,
  onCopy,
}) => (
  <div className="flex items-center justify-between px-3 py-2 bg-theme-panel/30 border-b border-theme-border text-xs gap-2 flex-wrap">
    <div className="flex items-center gap-2">
      {isEditingTitle && activeArtifact ? (
        <input
          autoFocus
          value={titleInput}
          onChange={(e) => onTitleInputChange(e.target.value)}
          onBlur={onTitleCommit}
          onKeyDown={(e) => e.key === "Enter" && onTitleCommit()}
          className="bg-theme-panel text-theme-text px-2 py-0.5 rounded-md border border-theme-accent outline-none text-xs font-mono"
        />
      ) : (
        <span
          onDoubleClick={() => activeArtifact && onStartEditTitle()}
          className="font-mono font-semibold text-theme-text cursor-pointer hover:text-theme-accent transition-colors"
          title={activeArtifact ? "Double-click to rename" : "Drafting file"}
        >
          {activeArtifact?.title || effectiveDraft?.title || "untitled"}
        </span>
      )}

      <select
        value={currentLanguage}
        disabled={!activeArtifact || isStreaming}
        onChange={(e) => onLanguageChange(e.target.value as WorkspaceLanguage)}
        className={`${selectClass} text-theme-muted hover:text-theme-text`}
      >
        {WORKSPACE_LANGUAGE_OPTIONS.map(([val, label]) => (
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
          onChange={(e) => onVersionChange(Number(e.target.value))}
          className={`${selectClass} text-theme-accent`}
          title="Switch version snapshot"
        >
          {activeArtifact.versions.map((v) => (
            <option key={v.version} value={v.version} className="bg-theme-bg">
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
          onClick={onRunOrStop}
          disabled={
            !activeRunId && (isStreaming || toolchainInfo?.available === false)
          }
          title={
            !activeRunId
              ? toolchainInfo?.available === false
                ? toolchainInfo.reason || "Toolchain unavailable"
                : "Run on host sandbox"
              : undefined
          }
          className={`${btnBase} font-medium ${
            activeRunId
              ? "bg-red-600 hover:bg-red-500 text-white"
              : "bg-theme-accent hover:bg-theme-accent-hover text-theme-bg"
          }`}
        >
          {activeRunId ? (
            <Square className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3" />
          )}
          <span>{activeRunId ? "Stop" : "Run"}</span>
        </button>
      )}

      {isExecutable && hasFixHandler && (
        <button
          type="button"
          onClick={onToggleAutoFix}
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
          onClick={() => onToggleTab("preview")}
          className={btnToggleClass(outputTab === "preview")}
        >
          <Eye className="w-3 h-3" />
          <span>Preview</span>
        </button>
      )}

      {hasRunResult && (
        <button
          type="button"
          onClick={() => onToggleTab("console")}
          className={btnToggleClass(outputTab === "console")}
        >
          <Terminal className="w-3 h-3" />
          <span>Console</span>
        </button>
      )}

      {activeArtifact && activeArtifact.versions.length > 1 && (
        <button
          type="button"
          onClick={onToggleDiff}
          className={btnToggleClass(showDiff)}
        >
          <GitCompare className="w-3 h-3" />
          <span>{showDiff ? "Editor" : "Diff"}</span>
        </button>
      )}

      {activeArtifact && isDirty && (
        <button
          type="button"
          onClick={onSaveVersion}
          className={`${btnBase} font-medium bg-emerald-600 hover:bg-emerald-500 text-white`}
        >
          <Save className="w-3 h-3" />
          <span>Save v{activeArtifact.versions.length + 1}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onCopy}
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
);
