//src/renderer/src/components/MediaModals.tsx
import { MediaModalsProps } from "@renderer/types";
import { FileText, Loader2, MessageSquarePlus, X } from "lucide-react";
import React from "react";

export const MediaModals: React.FC<MediaModalsProps> = ({
  isModalBlocking,
  isPreprocessing,
  preprocessingLabel,
  pendingImageChoice,
  pendingDoc,
  onDismissImageChoice,
  onChooseAttachImage,
  onChoosePreprocessImage,
  onDismissPendingModal,
  onChoosePendingCanvas,
  onChoosePendingPrompt,
}) => {
  if (!isModalBlocking) return null;

  const isAudioDoc = pendingDoc?.metadata?.kind === "audio";
  const isHtmlDoc = pendingDoc?.metadata?.kind === "html";
  const hasDocText = Boolean(pendingDoc?.content.trim());
  const docConfidencePct =
    typeof pendingDoc?.metadata?.confidence === "number"
      ? `${Math.round(pendingDoc.metadata.confidence * 100)}%`
      : null;

  const docWarnings = pendingDoc?.warnings ?? [];
  const extractedEngineNote = docWarnings.find(
    (w) =>
      w.toLowerCase().startsWith("extracted via") ||
      w.toLowerCase().startsWith("transcribed via") ||
      w.toLowerCase().startsWith("converted via"),
  );
  const usedFallback = docWarnings.some((w) =>
    w.toLowerCase().includes("fallback"),
  );
  const successEngineLabel =
    extractedEngineNote?.replace(/\.$/, "") ||
    (isAudioDoc
      ? "Transcribed via local audio engine"
      : isHtmlDoc
        ? "Converted HTML to Markdown"
        : usedFallback
          ? "Extracted via Tesseract WASM fallback"
          : "Extracted via System Tesseract CLI");

  const realWarnings = docWarnings.filter(
    (w) =>
      !w.toLowerCase().startsWith("extracted via") &&
      !w.toLowerCase().startsWith("transcribed via") &&
      !w.toLowerCase().startsWith("converted via") &&
      !w.toLowerCase().includes("system ocr unavailable/failed") &&
      !w.toLowerCase().includes("no local audio transcription cli found"),
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-live="assertive"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-100 flex items-center justify-center bg-black/65 backdrop-blur-sm select-none ${
        isPreprocessing ? "cursor-wait" : ""
      }`}
    >
      {isPreprocessing ? (
        <div className="max-w-sm w-full mx-4 rounded-2xl bg-theme-panel border-2 border-theme-accent/60 p-6 shadow-2xl flex flex-col items-center text-center gap-3">
          <div className="w-12 h-12 rounded-full bg-theme-accent/15 border border-theme-accent/30 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-theme-accent animate-spin" />
          </div>
          <p className="text-sm font-semibold text-theme-text">
            {preprocessingLabel}
          </p>
          <p className="text-xs text-theme-muted leading-relaxed">
            Please wait while content is processed and prepared for your next
            step.
          </p>
        </div>
      ) : pendingImageChoice ? (
        <div className="max-w-md w-full mx-4 rounded-2xl bg-theme-panel border-2 border-theme-accent/60 p-6 shadow-2xl flex flex-col gap-4 text-left">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-theme-text">
                Image Detected — Choose Mode
              </p>
              <p className="text-xs text-theme-muted mt-0.5 font-mono truncate max-w-xs">
                {pendingImageChoice.sourceName}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissImageChoice}
              className="p-1.5 rounded-lg text-theme-muted hover:text-theme-text hover:bg-theme-bg/60 transition cursor-pointer"
              aria-label="Cancel image"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl bg-theme-bg border border-theme-border p-2 flex items-center justify-center max-h-56 overflow-hidden">
            <img
              src={pendingImageChoice.previewUrl}
              alt={pendingImageChoice.sourceName}
              className="max-h-52 w-auto rounded-lg object-contain"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onChooseAttachImage}
              className="group flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-theme-accent text-theme-bg border border-theme-accent hover:bg-theme-accent-hover transition cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4 transition" />
              <span>Attach as Image</span>
            </button>

            <button
              type="button"
              onClick={onChoosePreprocessImage}
              className="group flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-theme-bg text-theme-text border border-theme-border hover:bg-theme-accent hover:text-theme-bg hover:border-theme-accent transition cursor-pointer"
            >
              <FileText className="w-4 h-4 text-theme-muted group-hover:text-theme-bg transition" />
              <span>Preprocess (OCR)</span>
            </button>
          </div>
        </div>
      ) : (
        pendingDoc && (
          <div className="max-w-lg w-full mx-4 rounded-2xl bg-theme-panel border-2 border-theme-accent/60 p-6 shadow-2xl flex flex-col gap-4 text-left">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-theme-text">
                  {isAudioDoc
                    ? "Transcript Ready — Choose Destination"
                    : isHtmlDoc
                      ? "Markdown Ready — Choose Destination"
                      : "OCR Ready — Choose Destination"}
                </p>
                <p className="text-xs text-theme-muted mt-0.5 font-mono">
                  {pendingDoc.suggestedTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={onDismissPendingModal}
                className="p-1.5 rounded-lg text-theme-muted hover:text-theme-text hover:bg-theme-bg/60 transition cursor-pointer"
                aria-label="Discard result"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {hasDocText && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-300">
                <div className="flex items-center gap-2 font-medium">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/20 text-[10px] font-bold text-emerald-300">
                    ✓
                  </span>
                  <span>{successEngineLabel}</span>
                </div>
                {docConfidencePct && (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-200">
                    {docConfidencePct} match
                  </span>
                )}
              </div>
            )}

            {realWarnings.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2 text-xs text-amber-200 space-y-1">
                {realWarnings.map((warn, i) => (
                  <p key={i}>⚠️ {warn}</p>
                ))}
              </div>
            )}

            <div className="rounded-xl bg-theme-bg border border-theme-border p-3 max-h-48 overflow-y-auto font-mono text-xs whitespace-pre-wrap text-theme-text">
              {hasDocText
                ? pendingDoc.content.trim()
                : isAudioDoc
                  ? "No speech or transcript text detected in audio."
                  : isHtmlDoc
                    ? "No readable content extracted from HTML."
                    : "No text extracted from image."}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={onChoosePendingCanvas}
                className="group flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-theme-bg text-theme-text border border-theme-border hover:bg-theme-accent hover:text-theme-bg hover:border-theme-accent transition cursor-pointer"
              >
                <FileText className="w-4 h-4 text-theme-muted group-hover:text-theme-bg transition" />
                <span>Open in Canvas</span>
              </button>

              <button
                type="button"
                onClick={onChoosePendingPrompt}
                disabled={!hasDocText}
                className="group flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-theme-bg text-theme-text border border-theme-border hover:bg-theme-accent hover:text-theme-bg hover:border-theme-accent transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <MessageSquarePlus className="w-4 h-4 text-theme-muted group-hover:text-theme-bg transition" />
                <span>Add to Prompt</span>
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
};
