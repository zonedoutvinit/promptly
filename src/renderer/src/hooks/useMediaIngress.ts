//src/renderer/src/hooks/useMediaIngress.ts
import React, { useCallback, useEffect, useRef, useState } from "react";
import { htmlToMarkdown } from "@preprocessing/htmlToMarkdown";
import { ocrImage } from "@preprocessing/ocrImage";
import { transcribeAudio } from "@preprocessing/transcribeAudio";
import { NormalizedDocument, PreprocessTrigger } from "@preprocessing/types";
import {
  isAudioFile,
  isHtmlFile,
  isImageFile,
  looksLikeHtmlMarkup,
} from "../utils/chatHelpers";
import { PendingImageChoice, UseMediaIngressOptions } from "@renderer/types";

const waitForNextPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });

export function useMediaIngress({
  showWelcome,
  hasVision,
  attachImagesToDraft,
  createWorkspaceArtifact,
  setInput,
  setIsWorkspaceInspectMode,
}: UseMediaIngressOptions) {
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const [isPreprocessing, setIsPreprocessing] = useState(false);
  const [preprocessingLabel, setPreprocessingLabel] = useState(
    "Processing input...",
  );
  const [pendingDoc, setPendingDoc] = useState<NormalizedDocument | null>(null);
  const [pendingImageChoice, setPendingImageChoice] =
    useState<PendingImageChoice | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef(0);

  const isModalBlocking =
    isPreprocessing || Boolean(pendingDoc) || Boolean(pendingImageChoice);

  const openNormalizedInCanvas = useCallback(
    async (doc: NormalizedDocument) => {
      const trimmed = doc.content.trim();
      const fallbackWarningContent =
        !trimmed && doc.warnings.length > 0
          ? `> ⚠️ ${doc.warnings.join("\n>\n> ")}`
          : "";

      const finalContent = trimmed || fallbackWarningContent;
      if (!finalContent) return;

      await createWorkspaceArtifact?.(
        doc.suggestedTitle,
        doc.language,
        finalContent,
        "user",
      );
      setIsWorkspaceInspectMode(true);
      await waitForNextPaint();
    },
    [createWorkspaceArtifact, setIsWorkspaceInspectMode],
  );

  const runOcrOnImage = useCallback(
    async (
      trigger: PreprocessTrigger,
      payload: { file?: File; rawText?: string; sourceName?: string },
    ) => {
      const displayName =
        payload.sourceName ?? payload.file?.name ?? "screenshot/image";
      setPreprocessingLabel(`Running OCR on ${displayName}...`);
      setIsPreprocessing(true);
      try {
        const doc = await ocrImage({
          kind: "image",
          trigger,
          file: payload.file,
          rawText: payload.rawText,
          sourceName: displayName,
        });
        setPendingDoc(doc);
      } finally {
        setIsPreprocessing(false);
      }
    },
    [],
  );

  const handleChoosePendingCanvas = useCallback(() => {
    if (!pendingDoc) return;
    void openNormalizedInCanvas(pendingDoc);
    setPendingDoc(null);
  }, [pendingDoc, openNormalizedInCanvas]);

  const handleChoosePendingPrompt = useCallback(() => {
    if (!pendingDoc) return;
    const extracted = pendingDoc.content.trim();
    if (extracted) {
      setInput((prev) => {
        const base = prev.trim();
        return base ? `${base}\n\n${extracted}` : extracted;
      });
    }
    setPendingDoc(null);
  }, [pendingDoc, setInput]);

  const handleDismissPendingModal = useCallback(() => {
    setPendingDoc(null);
  }, []);

  const handleHtmlInput = useCallback(
    async (
      trigger: PreprocessTrigger,
      payload: { rawText?: string; file?: File; sourceUrl?: string },
    ) => {
      setPreprocessingLabel(
        payload.file?.name
          ? `Converting ${payload.file.name} to Markdown...`
          : "Converting HTML to Markdown...",
      );
      setIsPreprocessing(true);
      await waitForNextPaint();

      try {
        const doc = await htmlToMarkdown({
          kind: "html",
          trigger,
          rawText: payload.rawText,
          file: payload.file,
          sourceName: payload.file?.name,
          sourceUrl: payload.sourceUrl,
        });
        setPendingDoc(doc);
      } finally {
        setIsPreprocessing(false);
      }
    },
    [],
  );

  const handleImageInput = useCallback(
    async (
      trigger: PreprocessTrigger,
      payload: { file?: File; rawText?: string; sourceName?: string },
    ) => {
      if (payload.file && hasVision) {
        const previewUrl = URL.createObjectURL(payload.file);
        setPendingImageChoice({
          trigger,
          file: payload.file,
          sourceName: payload.sourceName ?? payload.file.name ?? "image.png",
          previewUrl,
        });
        return;
      }

      await runOcrOnImage(trigger, payload);
    },
    [hasVision, runOcrOnImage],
  );

  const handleChooseAttachImage = useCallback(async () => {
    if (!pendingImageChoice) return;
    const { file, previewUrl } = pendingImageChoice;
    setPendingImageChoice(null);
    URL.revokeObjectURL(previewUrl);
    await attachImagesToDraft?.([file]);
  }, [pendingImageChoice, attachImagesToDraft]);

  const handleChoosePreprocessImage = useCallback(async () => {
    if (!pendingImageChoice) return;
    const { trigger, file, sourceName, previewUrl } = pendingImageChoice;
    setPendingImageChoice(null);
    URL.revokeObjectURL(previewUrl);
    await runOcrOnImage(trigger, { file, sourceName });
  }, [pendingImageChoice, runOcrOnImage]);

  const handleDismissImageChoice = useCallback(() => {
    if (!pendingImageChoice) return;
    URL.revokeObjectURL(pendingImageChoice.previewUrl);
    setPendingImageChoice(null);
  }, [pendingImageChoice]);

  const handleAudioInput = useCallback(
    async (
      trigger: PreprocessTrigger,
      payload: { file: File; sourceName?: string },
    ) => {
      const displayName = payload.sourceName ?? payload.file.name ?? "audio";
      setPreprocessingLabel(`Transcribing ${displayName}...`);
      setIsPreprocessing(true);
      try {
        const doc = await transcribeAudio({
          kind: "audio",
          trigger,
          file: payload.file,
          sourceName: displayName,
        });
        setPendingDoc(doc);
      } finally {
        setIsPreprocessing(false);
      }
    },
    [],
  );

  const triggerImportFilePicker = useCallback(() => {
    if (isModalBlocking) return;
    fileInputRef.current?.click();
  }, [isModalBlocking]);

  const handleFilePickerChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;

      if (isImageFile(file)) {
        await handleImageInput("picker", { file });
        return;
      }

      if (isAudioFile(file)) {
        await handleAudioInput("picker", { file });
        return;
      }

      await handleHtmlInput("picker", { file });
    },
    [handleHtmlInput, handleImageInput, handleAudioInput],
  );

  useEffect(() => {
    if (showWelcome !== false) return;

    const hasRelevantDragPayload = (dt: DataTransfer | null): boolean => {
      if (!dt) return false;
      if (dt.types.includes("Files")) return true;
      if (dt.types.includes("text/html")) return true;
      return false;
    };

    const onDragEnter = (e: DragEvent) => {
      if (isModalBlocking) return;
      if (!hasRelevantDragPayload(e.dataTransfer)) return;
      e.preventDefault();
      dragCounterRef.current += 1;
      setIsDraggingMedia(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (isModalBlocking) return;
      if (!hasRelevantDragPayload(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (isModalBlocking) return;
      if (!hasRelevantDragPayload(e.dataTransfer)) return;
      e.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDraggingMedia(false);
      }
    };

    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingMedia(false);
      if (isModalBlocking) return;

      const dt = e.dataTransfer;
      if (!dt) return;

      const files = Array.from(dt.files || []);

      const imageFile = files.find(isImageFile);
      if (imageFile) {
        await handleImageInput("drop", { file: imageFile });
        return;
      }

      const audioFile = files.find(isAudioFile);
      if (audioFile) {
        await handleAudioInput("drop", { file: audioFile });
        return;
      }

      const htmlFile = files.find(isHtmlFile);
      if (htmlFile) {
        await handleHtmlInput("drop", { file: htmlFile });
        return;
      }

      const droppedHtml = dt.getData("text/html");
      const droppedUri = dt.getData("text/uri-list")?.trim() || undefined;
      if (droppedHtml && looksLikeHtmlMarkup(droppedHtml)) {
        await handleHtmlInput("drop", {
          rawText: droppedHtml,
          sourceUrl: droppedUri,
        });
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);

    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [
    showWelcome,
    isModalBlocking,
    handleHtmlInput,
    handleImageInput,
    handleAudioInput,
  ]);

  const handlePaste = useCallback(
    async (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (isModalBlocking) {
        e.preventDefault();
        return;
      }

      const clipboard = e.clipboardData;
      if (!clipboard) return;

      const pastedFiles = Array.from(clipboard.files || []);

      const imageFile = pastedFiles.find(isImageFile);
      if (imageFile) {
        e.preventDefault();
        await handleImageInput("paste", {
          file: imageFile,
          sourceName: imageFile.name || "pasted-screenshot.png",
        });
        return;
      }

      const audioFile = pastedFiles.find(isAudioFile);
      if (audioFile) {
        e.preventDefault();
        await handleAudioInput("paste", {
          file: audioFile,
          sourceName: audioFile.name,
        });
        return;
      }

      const htmlFile = pastedFiles.find(isHtmlFile);
      if (htmlFile) {
        e.preventDefault();
        await handleHtmlInput("paste", { file: htmlFile });
        return;
      }

      const plainText = clipboard.getData("text/plain");
      const htmlData = clipboard.getData("text/html");

      const looksLikeMarkdown =
        /(?:^|\n)\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|```|>|\|.+\|)/m.test(plainText);

      if (plainText && looksLikeMarkdown) {
        e.preventDefault();
        const cleaned = plainText.replace(/\r\n/g, "\n").trim();
        setPendingDoc({
          content: cleaned,
          suggestedTitle: "pasted-markdown.md",
          language: "markdown",
          warnings: [],
          metadata: {
            kind: "html",
            trigger: "paste",
            charCount: cleaned.length,
            wordCount: cleaned ? cleaned.split(/\s+/).length : 0,
            processedAt: Date.now(),
          },
        });
        return;
      }

      if (htmlData && looksLikeHtmlMarkup(htmlData)) {
        e.preventDefault();
        await handleHtmlInput("paste", { rawText: htmlData });
      }
    },
    [isModalBlocking, handleHtmlInput, handleImageInput, handleAudioInput],
  );

  return {
    fileInputRef,
    isDraggingMedia,
    isPreprocessing,
    preprocessingLabel,
    pendingDoc,
    pendingImageChoice,
    isModalBlocking,
    triggerImportFilePicker,
    handleFilePickerChange,
    handlePaste,
    handleChooseAttachImage,
    handleChoosePreprocessImage,
    handleDismissImageChoice,
    handleChoosePendingCanvas,
    handleChoosePendingPrompt,
    handleDismissPendingModal,
  };
}
