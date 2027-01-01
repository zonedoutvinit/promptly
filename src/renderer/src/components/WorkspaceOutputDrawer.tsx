//src/renderer/src/components/WorkspaceOutputDrawer.tsx
import type { WorkspaceOutputDrawerProps } from "@renderer/types";
import { buildWorkspacePreviewSrcDoc } from "@renderer/utils/workspaceHelpers";
import {
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import React, { useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { CodeBlock } from "./CodeBlock";

const FLUID_VIEWPORT_TRANSITION =
  "transition-[max-width,width,border-radius] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]";

export const WorkspaceOutputDrawer: React.FC<WorkspaceOutputDrawerProps> = ({
  outputTab,
  currentLanguage,
  content,
  supportsPreview,
  runResult,
  retryStatus,
  onClose,
  onExpandedChange,
}) => {
  const [previewFrame, setPreviewFrame] = useState<"desktop" | "mobile">(
    "desktop",
  );
  const [previewSize, setPreviewSize] = useState<"compact" | "expanded">(
    "compact",
  );
  const [refreshNonce, setRefreshNonce] = useState(0);

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const prevRectRef = useRef<DOMRect | null>(null);

  const isConsole = outputTab === "console" && Boolean(runResult);
  const isMarkdownPreview = !isConsole && currentLanguage === "markdown";
  const isFullCanvasPreview = !isConsole && previewSize === "expanded";

  // FLIP animation: glide smoothly between compact drawer and full-workspace overlay
  useLayoutEffect(() => {
    const el = drawerRef.current;
    const prev = prevRectRef.current;
    if (!el || !prev) return;

    const next = el.getBoundingClientRect();
    prevRectRef.current = null;

    if (
      prev.width === 0 ||
      prev.height === 0 ||
      next.width === 0 ||
      next.height === 0
    ) {
      return;
    }

    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    const sx = prev.width / next.width;
    const sy = prev.height / next.height;

    el.style.transformOrigin = "top left";
    el.style.transition = "none";
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;

    const frameId = requestAnimationFrame(() => {
      el.style.transition =
        "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 320ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translate3d(0, 0, 0) scale(1, 1)";
    });

    return () => cancelAnimationFrame(frameId);
  }, [isFullCanvasPreview, outputTab]);

  if (outputTab === "console" && !runResult) return null;
  if (outputTab === "preview" && !supportsPreview) return null;

  const togglePreviewSize = () => {
    if (drawerRef.current) {
      prevRectRef.current = drawerRef.current.getBoundingClientRect();
    }
    setPreviewSize((prev) => {
      const next = prev === "expanded" ? "compact" : "expanded";
      onExpandedChange?.(!isConsole && next === "expanded");
      return next;
    });
  };

  const handleClose = () => {
    prevRectRef.current = null;
    if (drawerRef.current) {
      drawerRef.current.style.transition = "";
      drawerRef.current.style.transform = "";
      drawerRef.current.style.transformOrigin = "";
    }
    setPreviewSize("compact");
    onExpandedChange?.(false);
    onClose();
  };

  const drawerClass = isConsole
    ? "h-48 bg-theme-panel/50 shrink-0 border-t border-theme-border"
    : isFullCanvasPreview
      ? "absolute inset-0 z-20 bg-theme-bg shadow-2xl will-change-transform"
      : "h-80 shrink-0 border-t border-theme-border bg-theme-panel/40 will-change-transform";

  return (
    <div
      ref={drawerRef}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "transform") {
          e.currentTarget.style.transition = "";
          e.currentTarget.style.transformOrigin = "";
        }
      }}
      className={`${drawerClass} flex flex-col font-mono text-xs overflow-hidden`}
    >
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-theme-border bg-theme-panel/60 text-[11px] gap-2 shrink-0">
        {isConsole && runResult ? (
          <div className="flex items-center gap-2 min-w-0">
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
            <span className="text-theme-muted truncate">
              {runResult.durationMs}ms
              {runResult.truncated ? " · truncated" : ""}
            </span>
            {retryStatus && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] shrink-0">
                {retryStatus}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-theme-muted truncate">
              {isMarkdownPreview
                ? "Markdown Preview"
                : `Sandboxed Preview (${currentLanguage})`}
            </span>
            <div className="flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => setPreviewFrame("desktop")}
                title="Desktop width preview"
                aria-label="Desktop width preview"
                className={`p-1 rounded transition-colors cursor-pointer ${
                  previewFrame === "desktop"
                    ? "bg-theme-accent/20 text-theme-accent"
                    : "text-theme-muted hover:text-theme-text"
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewFrame("mobile")}
                title="Mobile width preview (390px)"
                aria-label="Mobile width preview (390px)"
                className={`p-1 rounded transition-colors cursor-pointer ${
                  previewFrame === "mobile"
                    ? "bg-theme-accent/20 text-theme-accent"
                    : "text-theme-muted hover:text-theme-text"
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRefreshNonce((n) => n + 1)}
                title="Reload preview"
                aria-label="Reload preview"
                className="p-1 rounded text-theme-muted hover:text-theme-text transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={togglePreviewSize}
                title={
                  isFullCanvasPreview
                    ? "Compact drawer preview"
                    : "Expand to full workspace"
                }
                aria-label={
                  isFullCanvasPreview
                    ? "Compact drawer preview"
                    : "Expand to full workspace"
                }
                className={`p-1 rounded transition-colors cursor-pointer ${
                  isFullCanvasPreview
                    ? "bg-theme-accent/20 text-theme-accent"
                    : "text-theme-muted hover:text-theme-text"
                }`}
              >
                {isFullCanvasPreview ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleClose}
          title="Close output"
          aria-label="Close output"
          className="p-1 rounded text-theme-muted hover:text-theme-text hover:bg-theme-panel/80 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {isConsole && runResult ? (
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
      ) : isMarkdownPreview ? (
        <div
          className={`flex-1 min-h-0 overflow-auto bg-theme-bg text-theme-text font-sans text-sm leading-relaxed select-text flex justify-center ${
            isFullCanvasPreview ? "p-6" : "p-4"
          }`}
        >
          <article
            key={`md-${refreshNonce}`}
            className={`w-full ${FLUID_VIEWPORT_TRANSITION} ${
              previewFrame === "mobile"
                ? "max-w-97.5 border border-theme-border/60 rounded-xl p-4 bg-theme-panel/25 shadow-sm"
                : "max-w-4xl p-1"
            }`}
          >
            <ReactMarkdown
              components={{
                h1: ({ children }) => (
                  <h1 className="text-2xl font-bold text-theme-text mt-2 mb-3 pb-2 border-b border-theme-border/60">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="text-xl font-semibold text-theme-text mt-5 mb-2 pb-1.5 border-b border-theme-border/40">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="text-base font-semibold text-theme-text mt-4 mb-1.5">
                    {children}
                  </h3>
                ),
                p: ({ children }) => (
                  <p className="my-2.5 leading-relaxed wrap-break-word">
                    {children}
                  </p>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold text-theme-text">
                    {children}
                  </strong>
                ),
                em: ({ children }) => <em className="italic">{children}</em>,
                a: ({ href, children }) => (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="text-theme-accent underline decoration-theme-accent/50 underline-offset-2 hover:decoration-theme-accent"
                  >
                    {children}
                  </a>
                ),
                ul: ({ children }) => (
                  <ul className="list-disc pl-6 my-2.5 space-y-1">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal pl-6 my-2.5 space-y-1">
                    {children}
                  </ol>
                ),
                blockquote: ({ children }) => (
                  <blockquote className="border-l-4 border-theme-accent/50 bg-theme-panel/30 pl-4 pr-3 py-2 my-3 italic text-theme-muted rounded-r-md">
                    {children}
                  </blockquote>
                ),
                hr: () => <hr className="my-5 border-theme-border/60" />,
                table: ({ children }) => (
                  <div className="my-3 w-full overflow-x-auto rounded-lg border border-theme-border/60">
                    <table className="w-full border-collapse text-xs text-left">
                      {children}
                    </table>
                  </div>
                ),
                th: ({ children }) => (
                  <th className="px-3 py-2 bg-theme-panel/70 border-b border-theme-border/60 font-semibold">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="px-3 py-2 border-b border-theme-border/30">
                    {children}
                  </td>
                ),
                pre: ({ children }) => <>{children}</>,
                code: ({ className, children }) => {
                  const isFencedBlock =
                    Boolean(className && /language-/i.test(className)) ||
                    (typeof children === "string" && children.includes("\n"));

                  if (isFencedBlock) {
                    return (
                      <CodeBlock className={className}>{children}</CodeBlock>
                    );
                  }

                  return (
                    <code className="px-1.5 py-0.5 rounded bg-theme-panel/80 border border-theme-border/40 font-mono text-[12px] text-theme-accent">
                      {children}
                    </code>
                  );
                },
              }}
            >
              {content || "*Nothing to preview yet.*"}
            </ReactMarkdown>
          </article>
        </div>
      ) : (
        <div
          className={`flex-1 min-h-0 w-full bg-theme-bg/70 flex justify-center overflow-hidden ${
            isFullCanvasPreview ? "p-4" : "p-2"
          }`}
        >
          <div
            className={`h-full flex justify-center ${FLUID_VIEWPORT_TRANSITION} ${
              previewFrame === "mobile"
                ? "w-full max-w-97.5"
                : "w-full max-w-full"
            }`}
          >
            <iframe
              key={`${currentLanguage}-${refreshNonce}`}
              title="Workspace Preview"
              sandbox={currentLanguage === "html" ? "allow-scripts" : ""}
              srcDoc={buildWorkspacePreviewSrcDoc(currentLanguage, content)}
              className={`w-full h-full rounded-xl border border-theme-border/60 shadow-sm ${
                currentLanguage === "html" ? "bg-white" : "bg-[#111827]"
              }`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
