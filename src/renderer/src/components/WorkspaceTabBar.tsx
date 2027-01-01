//src/renderer/src/components/WorkspaceTabBar.tsx
import type { WorkspaceTabBarProps } from "@renderer/types";
import { FileCode2, Plus, X } from "lucide-react";
import React from "react";

export const WorkspaceTabBar: React.FC<WorkspaceTabBarProps> = ({
  artifacts,
  activeArtifactId,
  isDirty,
  onSelectArtifact,
  onDeleteArtifact,
  onCreateBlankFile,
  onCloseWorkspace,
}) => (
  <div className="flex items-center justify-between px-2 py-1.5 bg-theme-panel/60 border-b border-theme-border gap-2">
    <div className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-1">
      {artifacts.map((art) => {
        const isActive = art.id === activeArtifactId;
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
        onClick={onCreateBlankFile}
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
);
