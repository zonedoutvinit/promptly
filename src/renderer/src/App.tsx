// src/renderer/src/App.tsx
import {
  createOcrAdapterChain,
  lazyTesseractOcrAdapter,
  setOcrEngineAdapter,
  systemIpcOcrAdapter,
} from "@preprocessing/ocrImage";
import {
  createAudioAdapterChain,
  ipcAudioAdapter,
  lazyTransformersAudioAdapter,
  setAudioEngineAdapter,
} from "@preprocessing/transcribeAudio";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChatWindow } from "./components/ChatWindow";
import { ContextSidebar } from "./components/ContextSidebar";
import { EmptyStateCanvas } from "./components/EmptyStateCanvas";
import { Header } from "./components/Header";
import { MediaModals } from "./components/MediaModals";
import { MessageForm } from "./components/MessageForm";
import { PromptOptions } from "./components/PromptOptions";
import { Sidebar } from "./components/Sidebar";
import { WelcomeModal } from "./components/WelcomeModal";
import { useMediaIngress } from "./hooks/useMediaIngress";
import { useChatStore } from "./store";
import { getModelSuggestedPrompts } from "./utils/chatHelpers";

export default function App() {
  const {
    messages,
    isLoading,
    sendMessage,
    fetchModels,
    sessions,
    currentSessionId,
    createNewSession,
    selectSession,
    deleteSession,
    loadSessionsFromStorage,
    onUpdateUserMessage,
    onRegenerateFromCheckpoint,
    createWorkspaceArtifact,
    modelCapabilities = [],
    pendingAttachments = [],
    attachImagesToDraft,
  } = useChatStore();

  const [input, setInput] = useState("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<"dynamic" | "generic">("dynamic");
  const [showWelcome, setShowWelcome] = useState<boolean | null>(null);
  const [isWorkspaceInspectMode, setIsWorkspaceInspectMode] = useState(false);
  const [inspectedArtifactId, setInspectedArtifactId] = useState<string | null>(
    null,
  );

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const hasVision = modelCapabilities.includes("vision");

  const media = useMediaIngress({
    showWelcome,
    hasVision,
    attachImagesToDraft,
    createWorkspaceArtifact,
    setInput,
    setIsWorkspaceInspectMode,
  });

  const visibleSessions = useMemo(
    () => sessions.filter((s) => s.messages && s.messages.length > 0),
    [sessions],
  );

  const handleCloseWorkspaceInspect = useCallback(() => {
    setIsWorkspaceInspectMode(false);
    setInspectedArtifactId(null);
  }, []);

  // Register OCR and Audio adapter chains once
  useEffect(() => {
    setOcrEngineAdapter(
      createOcrAdapterChain(
        [systemIpcOcrAdapter, lazyTesseractOcrAdapter],
        "promptly-ocr-chain",
      ),
    );
    setAudioEngineAdapter(
      createAudioAdapterChain(
        [ipcAudioAdapter, lazyTransformersAudioAdapter],
        "promptly-audio-chain",
      ),
    );
    return () => {
      setOcrEngineAdapter(null);
      setAudioEngineAdapter(null);
    };
  }, []);

  const handleSidebarSelectSession = useCallback(
    (sessionId: string) => {
      selectSession(sessionId);
      setIsWorkspaceInspectMode(false);
    },
    [selectSession],
  );

  const handleSidebarSelectArtifact = useCallback((artifactId: string) => {
    setInspectedArtifactId(artifactId);
    setIsWorkspaceInspectMode(true);
  }, []);

  const handleSidebarDeleteSession = useCallback(
    (sessionId: string) => {
      const deletingActive = sessionId === currentSessionId;
      deleteSession(sessionId);
      if (deletingActive) {
        setIsWorkspaceInspectMode(false);
        setInspectedArtifactId(null);
      }
    },
    [currentSessionId, deleteSession],
  );

  const handleSidebarNewChat = useCallback(() => {
    setIsWorkspaceInspectMode(false);
    setInspectedArtifactId(null);
    createNewSession();
  }, [createNewSession]);

  useEffect(() => {
    const hasCompletedOnboarding = localStorage.getItem(
      "promptly_onboarding_done",
    );
    setShowWelcome(!hasCompletedOnboarding);
  }, []);

  useEffect(() => {
    if (showWelcome === false) {
      fetchModels();
      loadSessionsFromStorage();
    }
  }, [fetchModels, loadSessionsFromStorage, showWelcome]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const hasMessages = messages.length > 0;
  const showActiveWorkspacePane = hasMessages || isWorkspaceInspectMode;
  const lastMessage = hasMessages ? messages[messages.length - 1] : null;
  const showOptions =
    hasMessages && !isLoading && lastMessage?.role === "assistant";

  const isProcessingSuggestions = isLoading && messages.length > 0;

  const dynamicSuggestedPrompts = useMemo(() => {
    if (!showOptions || !lastMessage) return [];
    return getModelSuggestedPrompts(lastMessage);
  }, [lastMessage, showOptions, currentSessionId]);

  useEffect(() => {
    setActiveTab(dynamicSuggestedPrompts.length === 0 ? "generic" : "dynamic");
  }, [dynamicSuggestedPrompts.length]);

  const handleSubmit = (e?: React.FormEvent, customText?: string) => {
    if (e) e.preventDefault();
    if (media.isModalBlocking) return;
    const textToSend = customText || input;
    if (!textToSend.trim() && pendingAttachments.length === 0) return;
    sendMessage(textToSend);
    setInput("");
  };

  const renderFooterContents = () => (
    <>
      {isProcessingSuggestions ? (
        <div className="flex items-center gap-2 animate-pulse px-4 py-2 text-xs text-theme-muted">
          <div className="w-1.5 h-1.5 rounded-full bg-theme-accent" />
          Analyzing path...
        </div>
      ) : showOptions ? (
        <PromptOptions
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          dynamicSuggestedPrompts={dynamicSuggestedPrompts}
          onSubmit={(text) => handleSubmit(undefined, text)}
        />
      ) : null}

      <MessageForm
        input={input}
        setInput={setInput}
        isLoading={isLoading || media.isModalBlocking}
        onSubmit={(e) => handleSubmit(e)}
        onImportClick={media.triggerImportFilePicker}
      />
    </>
  );

  if (showWelcome === null) {
    return <div className="h-screen w-screen bg-theme-bg" />;
  }

  if (showWelcome === true) {
    return (
      <div className="h-screen w-screen bg-theme-bg flex items-center justify-center relative">
        <WelcomeModal onComplete={() => setShowWelcome(false)} />
      </div>
    );
  }

  return (
    <div
      onPaste={media.handlePaste}
      aria-busy={media.isModalBlocking}
      className="relative flex h-screen w-screen bg-theme-bg text-theme-text overflow-hidden transition-colors duration-200"
    >
      <MediaModals
        isModalBlocking={media.isModalBlocking}
        isPreprocessing={media.isPreprocessing}
        preprocessingLabel={media.preprocessingLabel}
        pendingImageChoice={media.pendingImageChoice}
        pendingDoc={media.pendingDoc}
        onDismissImageChoice={media.handleDismissImageChoice}
        onChooseAttachImage={media.handleChooseAttachImage}
        onChoosePreprocessImage={media.handleChoosePreprocessImage}
        onDismissPendingModal={media.handleDismissPendingModal}
        onChoosePendingCanvas={media.handleChoosePendingCanvas}
        onChoosePendingPrompt={media.handleChoosePendingPrompt}
      />

      <input
        ref={media.fileInputRef}
        type="file"
        accept=".html,.htm,text/html,image/*,audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac"
        onChange={media.handleFilePickerChange}
        className="hidden"
      />

      {media.isDraggingMedia && !media.isModalBlocking && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-theme-bg/80 backdrop-blur-xs border-2 border-dashed border-theme-accent">
          <div className="rounded-xl bg-theme-panel px-6 py-4 text-center shadow-lg border border-theme-border">
            <p className="text-sm font-medium text-theme-text">
              Drop HTML, image, or audio to preprocess
            </p>
            <p className="text-xs text-theme-muted mt-1">
              Opens in Canvas for review or prepares for prompt
            </p>
          </div>
        </div>
      )}

      <Sidebar
        isOpen={isSidebarOpen}
        setIsOpen={setIsSidebarOpen}
        sessions={visibleSessions}
        currentSessionId={currentSessionId}
        onSelectSession={handleSidebarSelectSession}
        onSelectArtifact={handleSidebarSelectArtifact}
        onDeleteSession={handleSidebarDeleteSession}
        onNewChat={handleSidebarNewChat}
      />

      <div className="flex-1 flex flex-col h-full overflow-hidden">
        <Header
          isSidebarOpen={isSidebarOpen}
          setIsSidebarOpen={setIsSidebarOpen}
        />

        <div className="flex-1 flex flex-row overflow-hidden w-full relative">
          {!showActiveWorkspacePane ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 min-w-0 overflow-y-auto">
              <div className="max-w-3xl w-full flex flex-col items-center justify-center space-y-8 animate-in fade-in zoom-in-95 duration-300">
                <EmptyStateCanvas />
                <div className="w-full bg-theme-bg">
                  {renderFooterContents()}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0 animate-in fade-in duration-200">
              <ChatWindow
                messages={messages}
                isLoading={isLoading}
                messagesEndRef={messagesEndRef}
                onUpdateUserMessage={onUpdateUserMessage}
                onRegenerateFromCheckpoint={onRegenerateFromCheckpoint}
                forceWorkspaceOpen={isWorkspaceInspectMode}
                inspectedArtifactId={inspectedArtifactId}
                onCloseWorkspaceInspect={handleCloseWorkspaceInspect}
              />

              <footer className="p-3 max-w-3xl w-full mx-auto space-y-4 shrink-0 bg-theme-bg animate-in slide-in-from-bottom-4 duration-300">
                {renderFooterContents()}
              </footer>
            </div>
          )}

          <ContextSidebar />
        </div>
      </div>
    </div>
  );
}
