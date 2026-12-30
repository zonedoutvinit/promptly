//src/renderer/src/components/CitationPills.tsx
import React from "react";

export function renderTextWithCitations(
  node: React.ReactNode,
  onSelectCitation?: (citationIndex: number) => void,
): React.ReactNode {
  if (typeof node === "string") {
    const citationSplitRegex = /(\[\s*cite\s*:\s*\d+(?:\s*,\s*\d+)*\s*\])/gi;
    const citationMatchRegex = /^\[\s*cite\s*:\s*(\d+(?:\s*,\s*\d+)*)\s*\]$/i;

    const parts = node.split(citationSplitRegex);
    if (parts.length === 1) return node;

    return parts.map((part, i) => {
      const match = citationMatchRegex.exec(part.trim());
      if (!match) return part;

      const nums = match[1]
        .split(",")
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);

      if (nums.length === 0) return part;

      return (
        <span
          key={`cite-group-${i}`}
          className="inline-flex items-center align-middle mx-1 gap-1 select-none"
        >
          {nums.map((citationNum, j) => (
            <span
              key={`cite-${citationNum}-${i}-${j}`}
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCitation?.(citationNum);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectCitation?.(citationNum);
                }
              }}
              aria-label={`Inspect source ${citationNum} in Canvas`}
              title={`Source ${citationNum} · Open in Canvas`}
              className="inline-flex items-center justify-center p-1 rounded-[5px] text-[10px] font-medium tabular-nums leading-none text-theme-accent bg-theme-panel/90 hover:bg-theme-accent/15 border border-theme-border/80 hover:border-theme-accent/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-theme-accent transition-colors cursor-pointer"
            >
              {citationNum}
            </span>
          ))}
        </span>
      );
    });
  }

  if (Array.isArray(node)) {
    return node.map((child, i) => (
      <React.Fragment key={i}>
        {renderTextWithCitations(child, onSelectCitation)}
      </React.Fragment>
    ));
  }

  return node;
}
