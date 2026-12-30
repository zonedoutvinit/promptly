import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import type {
  ImageLightboxModalProps,
  SessionImageAttachmentMeta,
} from "@renderer/types";

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  attachment,
  onClose,
}) => {
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);

  const panStartRef = useRef({ x: 0, y: 0 });
  const backdropClickRef = useRef(false);
  const movedDuringPanRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  // Reset zoom/pan whenever a new attachment opens or modal closes
  useEffect(() => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
    setIsPanning(false);
    backdropClickRef.current = false;
    movedDuringPanRef.current = false;
    suppressNextClickRef.current = false;
  }, [attachment?.id]);

  // Escape key closes lightbox modal and resets state
  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;

  const resetView = () => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={attachment.name}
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
          onClose();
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
            {attachment.name}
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
            onClick={resetView}
            title="Reset zoom & pan"
            className="p-1.5 rounded-lg bg-theme-bg/70 hover:bg-theme-bg text-theme-text cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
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
        {attachment.previewUrl ? (
          <img
            src={attachment.previewUrl}
            alt={attachment.name}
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
  );
};
