//src/renderer/src/components/ObservedMessageItem.tsx
import {
  Check,
  ChevronDown,
  FileCode2,
  Pencil,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { renderTextWithCitations } from "./CitationPills";
import { LoadingDots } from "./LoadingDots";
import { ResponseTuningPopover } from "./ResponseTuningPopover";
import { useChatStore } from "../store";
import { ObservedItemProps } from "@renderer/types";

export const ObservedMessageItem: React.FC<ObservedItemProps> = ({
  msg,
  idx,
  isLoading,
  isSplitPane = false,
  activeArtifactAction = null,
  onUpdateUserMessage,
  onOpenArtifact,
  onRegenerateFromCheckpoint,
  onSelectCitation,
  sessionArtifactSummary,
}) => {
  const sessionAttachments = useChatStore(
    (state) => state.sessionAttachments ?? {},
  );

  const [isVisible, setIsVisible] = useState(true);
  const [height, setHeight] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sandboxed local UI states for this message instance explicitly
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [isThinkingOpen, setIsThinkingOpen] = useState(false);

  // Full-screen image lightbox state
  const [lightboxAttachmentId, setLightboxAttachmentId] = useState<
    string | null
  >(null);
  const [zoomLevel, setZoomLevel] = useState(1);

  const [isTuning, setIsTuning] = useState(false);
  // Tracks if the dropdown opens above or below the cog
  const [popoverDirection, setPopoverDirection] = useState<"above" | "below">(
    "below",
  );

  const [localTemp, setLocalTemp] = useState(0.7);
  const [localTopP, setLocalTopP] = useState(0.9);
  const [localFreqPenalty, setLocalFreqPenalty] = useState(0.0);
  const [localPresPenalty, setLocalPresPenalty] = useState(0.0);

  const editTextAreaRef = useRef<HTMLTextAreaElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0 });
  const backdropClickRef = useRef(false);
  const movedDuringPanRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  const isUser = msg.role === "user";

  const messageAttachments = isUser
    ? (msg.attachmentIds ?? [])
        .map((id) => sessionAttachments[id])
        .filter(Boolean)
    : [];

  const activeLightboxAttachment = lightboxAttachmentId
    ? sessionAttachments[lightboxAttachmentId]
    : null;

  const artifactBadgeLabel = !isUser
    ? msg.artifactSummary || sessionArtifactSummary
    : null;

  // Keep visible during split-pane transitions so layout shifts never leave a blank card
  useEffect(() => {
    setIsVisible(true);
  }, [isSplitPane]);

  useEffect(() => {
    setLocalTemp(msg.temperature ?? 0.7);
    setLocalTopP(msg.topP ?? 0.9);
    setLocalFreqPenalty(msg.frequencyPenalty ?? 0.0);
    setLocalPresPenalty(msg.presencePenalty ?? 0.0);
    setEditContent(msg.content);
  }, [msg]);

  // Intersection Observer for performance virtualization
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
        // Cache initial or visible height markers accurately
        if (entry.isIntersecting) {
          setHeight(entry.target.getBoundingClientRect().height);
        }
      },
      {
        root: null,
        rootMargin: "800px 0px 800px 0px",
      },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Recalculate and update precise dimensions if markdown streams or editor mounts updates
  useEffect(() => {
    if (containerRef.current && isVisible) {
      setHeight(containerRef.current.getBoundingClientRect().height);
    }
  }, [msg.content, isEditing, isVisible]);

  // Dynamic textarea height calculation
  useEffect(() => {
    if (isEditing && editTextAreaRef.current) {
      editTextAreaRef.current.style.height = "auto";
      editTextAreaRef.current.style.height = `${editTextAreaRef.current.scrollHeight}px`;
    }
  }, [editContent, isEditing]);

  // Click outside popover logic
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const clickedToggleButton =
        target instanceof Element &&
        target.closest(`[data-tuning-toggle='${idx}']`);

      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        !clickedToggleButton
      ) {
        setIsTuning(false);
      }
    };

    if (isTuning) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isTuning, idx]);

  // Escape key closes lightbox modal
  useEffect(() => {
    if (!lightboxAttachmentId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxAttachmentId(null);
        setZoomLevel(1);
        setPanOffset({ x: 0, y: 0 });
        setIsPanning(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxAttachmentId]);

  const openLightbox = (attachmentId: string) => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
    setIsPanning(false);
    movedDuringPanRef.current = false;
    suppressNextClickRef.current = false;
    setLightboxAttachmentId(attachmentId);
  };

  const closeLightbox = () => {
    setLightboxAttachmentId(null);
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
    setIsPanning(false);
    movedDuringPanRef.current = false;
    suppressNextClickRef.current = false;
  };

  // UI Action Handlers
  const handleStartEditing = () => {
    setEditContent(msg.content);
    setIsEditing(true);
    setIsTuning(false);
  };

  const handleSaveEdit = () => {
    const hasAttachments = (msg.attachmentIds?.length ?? 0) > 0;
    if ((editContent.trim() || hasAttachments) && onUpdateUserMessage) {
      onUpdateUserMessage(idx, editContent);
    }
    setIsEditing(false);
  };

  // Typed explicitly to HTMLButtonElement to accurately capture coordinates
  const handleToggleTuning = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!isTuning) {
      // Check vertical coordinate space relative to viewport midpoint
      const rect = e.currentTarget.getBoundingClientRect();
      const isBelowCenter = rect.top > window.innerHeight / 2;
      setPopoverDirection(isBelowCenter ? "above" : "below");

      setLocalTemp(msg.temperature ?? 0.7);
      setLocalTopP(msg.topP ?? 0.9);
      setLocalFreqPenalty(msg.frequencyPenalty ?? 0.0);
      setLocalPresPenalty(msg.presencePenalty ?? 0.0);
      setIsEditing(false);
    }
    setIsTuning(!isTuning);
  };

  const handleExecuteRegeneration = () => {
    if (onRegenerateFromCheckpoint) {
      onRegenerateFromCheckpoint(idx, {
        temperature: localTemp,
        topP: localTopP,
        frequencyPenalty: localFreqPenalty,
        presencePenalty: localPresPenalty,
      });
    }
    setIsTuning(false);
  };

  /* ================= RUNTIME RENDERING TREE ================= */
  if (!isVisible && height !== null) {
    return (
      <div
        ref={containerRef}
        style={{ height: `${height}px` }}
        // Matched structural parameters identically to prevent dimensional layout snapping
        className={`w-full pointer-events-none opacity-0 border border-transparent p-4 flex flex-col ${
          isUser ? "w-[60%] ml-auto" : "mr-auto"
        }`}
      />
    );
  }

  return (
    <>
      <div
        ref={containerRef}
        className={`group flex flex-col p-4 rounded-xl border transition-all duration-200 relative min-w-0 overflow-hidden ${
          isUser
            ? `${isSplitPane ? "w-[85%]" : "w-[60%]"} ml-auto bg-theme-panel border-theme-border text-theme-text`
            : `w-full mr-auto bg-theme-panel/40 border-theme-border/60 text-theme-text ${msg.isPruned ? "opacity-40" : ""}`
        }`}
      >
        {/* Upper Meta Info Header Bar */}
        <div className="flex items-center justify-between border-b border-theme-border/30 pb-2 mb-2 select-none gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-[10px] font-bold tracking-wider uppercase ${isUser ? "text-theme-muted" : "text-theme-accent"}`}
            >
              {isUser ? "User" : "Local Engine"}
            </span>

            {isUser && messageAttachments.length > 0 && (
              <div className="flex items-center gap-1">
                {messageAttachments.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => openLightbox(att.id)}
                    title={`View ${att.name}`}
                    aria-label={`View attachment ${att.name}`}
                    className="h-6.25 w-6.25 rounded-md overflow-hidden border border-theme-border/70 hover:border-theme-accent bg-theme-bg flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    {att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-[8px] font-mono text-theme-muted">
                        IMG
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {artifactBadgeLabel && (
              <button
                type="button"
                onClick={() => onOpenArtifact?.(artifactBadgeLabel)}
                title="Open file in Workspace Canvas"
                className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold bg-theme-accent/15 hover:bg-theme-accent/25 text-theme-accent px-2 py-0.5 rounded-md border border-theme-accent/30 transition-colors cursor-pointer"
              >
                <FileCode2 className="w-2.5 h-2.5" />
                <span>{artifactBadgeLabel}</span>
              </button>
            )}

            {!isUser && activeArtifactAction && (
              <div className="mb-2 inline-flex items-center gap-2 text-xs font-mono text-theme-accent bg-theme-accent/10 border border-theme-accent/25 px-2.5 py-1 rounded-lg">
                <LoadingDots />
                <span>{activeArtifactAction}</span>
              </div>
            )}

            {!isUser && (
              <div className="flex flex-wrap items-center gap-1.5 select-none animate-fadeIn">
                <span className="text-[9px] font-medium bg-theme-panel/80 px-2 py-0.5 rounded-md border border-theme-border/40 text-theme-muted transition-colors">
                  Creativity:{" "}
                  <span className="text-theme-accent font-semibold">
                    {msg.temperature === 0
                      ? "Factual"
                      : (msg.temperature ?? 0.7) > 1.0
                        ? "Wild"
                        : "Balanced"}
                  </span>
                </span>

                <span className="text-[9px] font-medium bg-theme-panel/80 px-2 py-0.5 rounded-md border border-theme-border/40 text-theme-muted transition-colors">
                  Word Pool:{" "}
                  <span className="text-theme-accent font-semibold">
                    {(msg.topP ?? 0.9) >= 0.9
                      ? "Wide"
                      : (msg.topP ?? 0.9) > 0.4
                        ? "Normal"
                        : "Strict"}
                  </span>
                </span>

                {msg.frequencyPenalty !== undefined &&
                  msg.frequencyPenalty !== 0 && (
                    <span className="text-[9px] font-medium bg-theme-panel/80 px-2 py-0.5 rounded-md border border-theme-border/40 text-theme-muted transition-colors">
                      Filter:{" "}
                      <span className="text-theme-accent font-semibold">
                        {msg.frequencyPenalty > 0 ? "Strict" : "Allowed"}
                      </span>
                    </span>
                  )}

                {msg.presencePenalty !== undefined &&
                  msg.presencePenalty !== 0 && (
                    <span className="text-[9px] font-medium bg-theme-panel/80 px-2 py-0.5 rounded-md border border-theme-border/40 text-theme-muted transition-colors">
                      Variation:{" "}
                      <span className="text-theme-accent font-semibold">
                        {msg.presencePenalty > 0 ? "Diverse" : "Focused"}
                      </span>
                    </span>
                  )}
              </div>
            )}
          </div>

          {/* Controls Toolbar */}
          {!isLoading && !isEditing && (
            <div className="flex items-center gap-1.5 relative shrink-0">
              {isUser ? (
                <button
                  type="button"
                  onClick={handleStartEditing}
                  className="p-1 hover:bg-theme-panel rounded text-theme-accent transition duration-150 cursor-pointer"
                  title="Edit prompt entry"
                >
                  <Pencil className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              ) : (
                <ResponseTuningPopover
                  idx={idx}
                  isTuning={isTuning}
                  popoverDirection={popoverDirection}
                  popoverRef={popoverRef}
                  values={{
                    temperature: localTemp,
                    topP: localTopP,
                    frequencyPenalty: localFreqPenalty,
                    presencePenalty: localPresPenalty,
                  }}
                  onChange={(next) => {
                    setLocalTemp(next.temperature);
                    setLocalTopP(next.topP);
                    setLocalFreqPenalty(next.frequencyPenalty);
                    setLocalPresPenalty(next.presencePenalty);
                  }}
                  onToggle={handleToggleTuning}
                  onRegenerate={handleExecuteRegeneration}
                />
              )}
            </div>
          )}
        </div>

        {/* CORE CONTENT WORKSPACE */}
        {isUser ? (
          isEditing ? (
            <div className="space-y-2 mt-1 w-full">
              <textarea
                ref={editTextAreaRef}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSaveEdit();
                  }
                  if (e.key === "Escape") {
                    setIsEditing(false);
                  }
                }}
                className="w-full bg-theme-bg border border-theme-border/80 focus:border-theme-accent/60 rounded-lg p-2 text-sm text-theme-text focus:outline-none font-mono resize-none leading-relaxed"
                rows={1}
                placeholder="Edit your prompt checkpoint..."
              />
              <div className="flex items-center justify-end gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="flex items-center gap-1 px-2.5 py-1 text-theme-muted hover:text-theme-text hover:bg-theme-panel/60 rounded-md transition cursor-pointer"
                >
                  <X className="w-3 h-3" /> Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={
                    !editContent.trim() &&
                    (msg.attachmentIds?.length ?? 0) === 0
                  }
                  className="flex items-center gap-1 px-2.5 py-1 bg-theme-accent text-theme-bg font-semibold rounded-md hover:bg-theme-accent-hover transition disabled:opacity-40 cursor-pointer"
                >
                  <Check className="w-3 h-3 stroke-[2.5]" /> Resubmit
                </button>
              </div>
            </div>
          ) : (
            msg.content && (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-theme-text break-all">
                {msg.content}
              </p>
            )
          )
        ) : (
          <div className="prose prose-invert prose-sm max-w-none text-theme-text leading-relaxed text-left w-full overflow-hidden break-all">
            {msg.thinking && (
              <details
                open={isThinkingOpen}
                onToggle={(e) => {
                  setIsThinkingOpen(e.currentTarget.open);
                }}
                className="mb-4 border border-theme-border/30 rounded-lg bg-theme-panel/20 group/thinking"
              >
                <summary className="list-none flex items-center gap-2 px-3 py-1.5 cursor-pointer text-theme-muted hover:text-theme-accent transition-colors rounded-lg">
                  <span className="text-[9px] font-medium uppercase tracking-widest opacity-80 grow">
                    Internal Reasoning
                  </span>
                  {isLoading &&
                    (!msg.content || msg.content.trim().length === 0) && (
                      <LoadingDots className="mr-2" />
                    )}
                  <ChevronDown className="w-3 h-3 transition-transform group-open/thinking:rotate-180" />
                </summary>
                <div className="p-3 border-t border-theme-border/20 text-xs text-theme-muted italic font-mono bg-theme-bg/50 break-all">
                  <ReactMarkdown
                    components={{
                      p: ({ children }) => (
                        <p className="wrap-break-word [word-break:normal]">
                          {children}
                        </p>
                      ),
                      li: ({ children }) => (
                        <li className="wrap-break-word [word-break:normal]">
                          {children}
                        </li>
                      ),
                    }}
                  >
                    {msg.thinking}
                  </ReactMarkdown>
                </div>
              </details>
            )}

            <ReactMarkdown
              components={{
                p: ({ children }) => (
                  <p className="wrap-break-word [word-break:normal] m-0">
                    {renderTextWithCitations(children, onSelectCitation)}
                  </p>
                ),
                li: ({ children }) => (
                  <li className="wrap-break-word [word-break:normal]">
                    {renderTextWithCitations(children, onSelectCitation)}
                  </li>
                ),
                blockquote: ({ children }) => (
                  <blockquote className="border-l-2 border-theme-accent/40 pl-3 my-2 italic text-theme-muted">
                    {renderTextWithCitations(children, onSelectCitation)}
                  </blockquote>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold text-theme-text">
                    {renderTextWithCitations(children, onSelectCitation)}
                  </strong>
                ),
                em: ({ children }) => (
                  <em className="italic">
                    {renderTextWithCitations(children, onSelectCitation)}
                  </em>
                ),
                td: ({ children }) => (
                  <td className="px-2 py-1 border border-theme-border/40">
                    {renderTextWithCitations(children, onSelectCitation)}
                  </td>
                ),
                ol: ({ children }) => (
                  <ol className="wrap-break-word [word-break:normal] list-decimal pl-4">
                    {children}
                  </ol>
                ),
                ul: ({ children }) => (
                  <ul className="wrap-break-word [word-break:normal] list-disc pl-4">
                    {children}
                  </ul>
                ),
                pre: ({ children }) => (
                  <pre className="whitespace-pre-wrap wrap-break-word [word-break:normal] w-full overflow-hidden bg-theme-bg/60 p-3 rounded-lg border border-theme-border/40 my-2">
                    {children}
                  </pre>
                ),
                code: ({ children }) => (
                  <code className="wrap-break-word whitespace-pre-wrap [word-break:normal] bg-theme-bg/80 px-1 py-0.5 rounded font-mono text-xs text-theme-accent">
                    {children}
                  </code>
                ),
              }}
            >
              {msg.content || ""}
            </ReactMarkdown>
          </div>
        )}
      </div>

      {/* Full-Screen Attachment Lightbox Modal (Pointer Pan + Zoom) */}
      {activeLightboxAttachment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeLightboxAttachment.name}
          onPointerDown={(e) => {
            backdropClickRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false;
              backdropClickRef.current = false;
              return;
            }
            if (
              e.target === e.currentTarget &&
              backdropClickRef.current &&
              !movedDuringPanRef.current
            ) {
              closeLightbox();
            }
            backdropClickRef.current = false;
            movedDuringPanRef.current = false;
          }}
          onPaste={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="fixed inset-0 z-120 h-screen w-screen flex flex-col bg-black/70 backdrop-blur-md select-none overflow-hidden"
        >
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-white/10 bg-theme-panel/80 text-theme-text"
          >
            <div className="min-w-0">
              <p className="text-xs font-mono font-semibold truncate">
                {activeLightboxAttachment.name}
              </p>
              <p className="text-[10px] font-mono text-theme-muted">
                {Math.round(zoomLevel * 100)}%
                {zoomLevel > 1 ? " · drag to pan" : ""}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setZoomLevel((z) => {
                    const next = Math.max(0.5, z - 0.25);
                    if (next <= 1) setPanOffset({ x: 0, y: 0 });
                    return next;
                  });
                }}
                title="Zoom out"
                className="p-1.5 rounded-lg bg-theme-bg/70 hover:bg-theme-bg text-theme-text cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(4, z + 0.25))}
                title="Zoom in"
                className="p-1.5 rounded-lg bg-theme-bg/70 hover:bg-theme-bg text-theme-text cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoomLevel(1);
                  setPanOffset({ x: 0, y: 0 });
                }}
                title="Reset zoom & pan"
                className="p-1.5 rounded-lg bg-theme-bg/70 hover:bg-theme-bg text-theme-text cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={closeLightbox}
                title="Close"
                className="p-1.5 rounded-lg bg-theme-bg/70 hover:bg-theme-bg text-theme-text cursor-pointer ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              backdropClickRef.current = false;
              movedDuringPanRef.current = false;
              if (zoomLevel <= 1) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setIsPanning(true);
              panStartRef.current = {
                x: e.clientX - panOffset.x,
                y: e.clientY - panOffset.y,
              };
            }}
            onPointerMove={(e) => {
              if (!isPanning || zoomLevel <= 1) return;
              const nextX = e.clientX - panStartRef.current.x;
              const nextY = e.clientY - panStartRef.current.y;
              if (
                Math.abs(nextX - panOffset.x) > 2 ||
                Math.abs(nextY - panOffset.y) > 2
              ) {
                movedDuringPanRef.current = true;
                suppressNextClickRef.current = true;
              }
              setPanOffset({ x: nextX, y: nextY });
            }}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              setIsPanning(false);
            }}
            onPointerCancel={() => {
              setIsPanning(false);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                movedDuringPanRef.current = false;
              }
            }}
            onWheel={(e) => {
              e.stopPropagation();
              const delta = e.deltaY < 0 ? 0.2 : -0.2;
              setZoomLevel((z) => {
                const next = Math.max(
                  0.5,
                  Math.min(4, Number((z + delta).toFixed(2))),
                );
                if (next <= 1) setPanOffset({ x: 0, y: 0 });
                return next;
              });
            }}
            className={`flex-1 min-h-0 w-full overflow-hidden p-6 flex items-center justify-center touch-none ${
              zoomLevel > 1
                ? isPanning
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
          >
            {activeLightboxAttachment.previewUrl ? (
              <img
                src={activeLightboxAttachment.previewUrl}
                alt={activeLightboxAttachment.name}
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomLevel})`,
                  transformOrigin: "center center",
                }}
                className="h-full w-full object-contain transition-transform duration-75 ease-out rounded-lg shadow-2xl"
              />
            ) : (
              <div className="text-xs font-mono text-theme-muted">
                Preview unavailable
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
