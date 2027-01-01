//src/renderer/src/components/WorkspaceEditorPane.tsx
import type { WorkspaceEditorPaneProps } from "@renderer/types";
import React from "react";

export const WorkspaceEditorPane: React.FC<WorkspaceEditorPaneProps> = ({
  editorScrollRef,
  textareaRef,
  showDiff,
  diffLines,
  lineCount,
  draftContent,
  citedRange,
  disabled,
  highlightedCitation,
  selection,
  onClearHighlightedCitation,
  onClearSelection,
  onDraftChange,
  onSelectText,
}) => (
  <>
    {!showDiff && highlightedCitation && (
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
          Target focus: Lines {selection.startLine}–{selection.endLine} selected
        </span>
        <button
          type="button"
          onClick={onClearSelection}
          className="hover:underline cursor-pointer"
        >
          Clear
        </button>
      </div>
    )}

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
                  className={`leading-5 px-1 rounded-xs transition-colors ${
                    isCited
                      ? "bg-theme-accent/25 text-theme-accent font-bold"
                      : ""
                  }`}
                >
                  {n}
                </div>
              );
            })}
          </div>

          <textarea
            ref={textareaRef}
            value={draftContent}
            onChange={(e) => onDraftChange(e.target.value)}
            onSelect={onSelectText}
            onKeyUp={onSelectText}
            disabled={disabled}
            spellCheck={false}
            rows={Math.max(lineCount, 1)}
            style={{ height: `${Math.max(lineCount, 1) * 20 + 24}px` }}
            placeholder="Write or paste content here, or ask Gemma in Workspace Mode..."
            className="flex-1 min-w-0 p-3 bg-transparent text-theme-text placeholder-theme-muted/50 outline-none resize-none leading-5 whitespace-pre overflow-hidden"
          />
        </div>
      )}
    </div>
  </>
);
