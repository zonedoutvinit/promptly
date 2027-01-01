// src/renderer/src/types/index.ts
import { NormalizedDocument, PreprocessTrigger } from "@preprocessing/types";
import React from "react";
import { StateCreator } from "zustand";
import {
  SandboxExecutionMode,
  SandboxRunResult,
  SandboxToolchainInfo,
} from "../../../shared/types";

export interface ChatState {
  sessions: ChatSession[];
  currentSessionId: string | null;
  messages: ChatMessage[];
  isLoading: boolean;
  model: string;
  availableModels: string[];
  settings: EngineSettings;
  theme: string;
  customPersonas: SystemProfile[];
  // Keyed map tracking concurrent background stream terminations cleanly
  abortControllers: Record<string, AbortController>;

  fetchModels: () => Promise<void>;
  setModel: (model: string) => void;
  setTheme: (theme: string) => void;

  modelCapabilities: ModelCapability[];
  modelCapabilitiesCache: Record<string, ModelCapability[]>; // key: `${provider}:${model}`
  isFetchingCapabilities: boolean;
  fetchModelCapabilities: (modelName?: string) => Promise<void>;

  // 🔄 Multi-Provider Real-time Orchestration
  setProvider: (provider: ProviderType) => Promise<void>;
  updateProviderConfig: (
    provider: ProviderType,
    config: Partial<ProviderConfig>,
    rawKey?: string,
  ) => Promise<void>;

  // 🎭 Persona Management Operations
  addPersona: (persona: Omit<SystemProfile, "id">) => void;
  updatePersona: (id: string, updated: Partial<SystemProfile>) => void;
  deletePersona: (id: string) => void;

  createNewSession: () => void;
  selectSession: (id: string) => void;
  deleteSession: (id: string) => Promise<void>;
  sendMessage: (content: string) => Promise<void>;
  // Accepts an optional specific sessionId to halt background updates
  stopGeneration: (id?: string) => void;
  loadSessionsFromStorage: () => Promise<void>;
  toggleMessagePin: (index: number) => Promise<void>;
  toggleMessagePrune: (index: number) => Promise<void>;
  getContextWindowLimit: () => number;

  onUpdateUserMessage: (index: number, newContent: string) => Promise<void>;
  onRegenerateFromCheckpoint: (
    index: number,
    overrides: {
      temperature: number;
      topP: number;
      frequencyPenalty: number;
      presencePenalty: number;
    },
  ) => Promise<void>;

  isFetchingModels: boolean;
  providerError: string | null;
  testProviderConnection: (
    provider: ProviderType,
  ) => Promise<{ success: boolean; message: string }>;

  // Search Config State
  search: {
    enabled: boolean;
    maxResults: number;
    status: SearchStatus;
  };
  // Actions
  setSearchEnabled: (enabled: boolean) => void;
  setSearchMaxResults: (count: number) => void;

  workspaceEnabled: boolean;
  artifacts: WorkspaceArtifact[];
  activeArtifactId: string | null;
  activeWorkspaceSelection: SelectionRange | null;

  setWorkspaceEnabled: (enabled: boolean) => void;
  setActiveArtifact: (id: string | null) => void;
  setActiveWorkspaceSelection: (selection: SelectionRange | null) => void;
  loadArtifactsForSession: (sessionId: string) => Promise<void>;
  createWorkspaceArtifact: (
    title?: string,
    language?: string,
    content?: string,
    source?: "user" | "assistant" | "preprocess",
  ) => Promise<WorkspaceArtifact | null>;
  updateWorkspaceArtifact: (updated: WorkspaceArtifact) => Promise<void>;
  deleteWorkspaceArtifact: (id: string) => Promise<void>;
  buildWorkspacePromptContext: (userPrompt: string) => {
    systemDirective: string | undefined;
    enrichedUserPrompt: string;
  };
  applyModelWorkspaceOutput: (
    rawAssistantText: string,
    userPrompt?: string,
  ) => Promise<{
    cleanedChatText: string;
    appliedCount: number;
    failedPatches: number;
  }>;
  highlightedCitation: HighlightedCitation | null;
  clearHighlightedCitation: () => void;
  openRagCitationInCanvas: (
    citationIndex: number,
    messageIndex?: number,
  ) => Promise<void>;

  pendingAttachments: SessionImageAttachmentMeta[];
  sessionAttachments: Record<string, SessionImageAttachmentMeta>; // keyed by attachment id

  attachImagesToDraft: (files: File[]) => Promise<SessionImageAttachmentMeta[]>;
  removePendingImageAttachment: (attachmentId: string) => Promise<void>;
  clearPendingAttachments: (deleteFromDB?: boolean) => Promise<void>;
  loadSessionAttachments: (sessionId: string) => Promise<void>;
  revokeSessionAttachmentUrls: (sessionId?: string) => void;
}

export type AppSlice<TSlice> = StateCreator<ChatState, [], [], TSlice>;

// ============================================================================
// CHAT & CONVERSATION
// ============================================================================

export interface ImageAttachment {
  id: string;
  sessionId: string;
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  blob: Blob; // raw binary payload stored natively in IndexedDB
  createdAt: number;
}

export interface ImageLightboxModalProps {
  attachment: SessionImageAttachmentMeta | null;
  onClose: () => void;
}

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  thinking?: string;
  isPinned?: boolean;
  isPruned?: boolean;
  temperature?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  artifactSummary?: string;
  citations?: RagCitation[];
  attachmentIds?: string[]; // IDs pointing into image_attachments store
}

export interface ChatDisplayMessage {
  id?: string;
  role: string;
  content: string;
  thinking?: string;
  isPinned?: boolean;
  isPruned?: boolean;
  temperature?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  artifactSummary?: string;
  citations?: RagCitation[];
  attachmentIds?: string[];
}

export interface SessionImageAttachmentMeta {
  id: string;
  sessionId: string;
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  createdAt: number;
  previewUrl?: string; // transient URL.createObjectURL(blob), revoke on cleanup
}

export interface ChatSession {
  id: string;
  title: string;
  model: string;
  messages: ChatMessage[];
  attachmentIds?: string[]; // master list of attachment IDs for this session
  updatedAt: number;
}

export interface TuningOverrides {
  temperature: number;
  topP: number;
  frequencyPenalty: number;
  presencePenalty: number;
}

export interface StreamingConfig {
  sessionId: string;
  historyForTelemetry: ChatMessage[];
  controller: AbortController;
  get: () => any;
  set: (fn: (state: any) => any) => void;
  overrides?: Record<string, any>;
  webContext?: string;
}

export type ModelCapability = "tools" | "vision" | "thinking" | "completion";

export interface PendingImageChoice {
  trigger: PreprocessTrigger;
  file: File;
  sourceName: string;
  previewUrl: string;
}

export interface UseMediaIngressOptions {
  showWelcome: boolean | null;
  hasVision: boolean;
  attachImagesToDraft?: (files: File[]) => Promise<unknown>;
  createWorkspaceArtifact?: (
    title?: string,
    language?: string,
    content?: string,
    source?: "user" | "assistant" | "preprocess",
  ) => Promise<unknown>;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  setIsWorkspaceInspectMode: React.Dispatch<React.SetStateAction<boolean>>;
}

export interface MediaModalsProps {
  isModalBlocking: boolean;
  isPreprocessing: boolean;
  preprocessingLabel: string;
  pendingImageChoice: {
    trigger: PreprocessTrigger;
    file: File;
    sourceName: string;
    previewUrl: string;
  } | null;
  pendingDoc: NormalizedDocument | null;
  onDismissImageChoice: () => void;
  onChooseAttachImage: () => void;
  onChoosePreprocessImage: () => void;
  onDismissPendingModal: () => void;
  onChoosePendingCanvas: () => void;
  onChoosePendingPrompt: () => void;
}

export interface CodeBlockProps {
  className?: string;
  children?: React.ReactNode;
}

// ============================================================================
// WORKSPACE & CANVAS
// ============================================================================

export type WorkspaceLanguage =
  | "markdown"
  | "python"
  | "typescript"
  | "tsx"
  | "javascript"
  | "jsx"
  | "html"
  | "css"
  | "json"
  | "sql"
  | "bash"
  | "rust"
  | "go";

export type ArtifactTabType = "editor" | "rag_source" | "terminal_output";

export interface ArtifactVersion {
  version: number;
  content: string;
  timestamp: number;
  source: "user" | "assistant" | "preprocess"; // Ready for Phase 2
  summary?: string;
}

export interface WorkspaceArtifact {
  id: string;
  sessionId: string;
  title: string;
  language: string;
  type: ArtifactTabType;
  content: string;
  versions: ArtifactVersion[];
  currentVersion: number;
  updatedAt: number;
}

export interface WorkspaceStateSlice {
  workspaceEnabled: boolean;
  artifacts: WorkspaceArtifact[];
  activeArtifactId: string | null;
  activeWorkspaceSelection: SelectionRange | null;
}

export interface SelectionRange {
  startLine: number;
  endLine: number;
  selectedText: string;
}

export interface LiveCanvasDraft {
  mode: "create" | "patch" | "fence";
  title?: string;
  language?: string;
  content: string;
}

export interface StreamSanitizeResult {
  text: string;
  activeArtifactAction: string | null;
  liveDraft: LiveCanvasDraft | null;
}

export interface DiffLine {
  type: "unchanged" | "added" | "removed";
  text: string;
}

export interface WorkspacePayloadContext {
  enabled: boolean;
  systemDirective?: string;
  activeFile?: {
    title: string;
    language: string;
    content: string;
  } | null;
  selection?: {
    startLine: number;
    endLine: number;
    selectedText: string;
  } | null;
}

export interface CitedRange {
  startLine: number;
  endLine: number;
  startChar: number;
  endChar: number;
}

export interface NumberedDiffLine {
  type: "unchanged" | "added" | "removed";
  text: string;
  oldNum: number | null;
  newNum: number | null;
}

export interface WorkspaceOutputDrawerProps {
  outputTab: "console" | "preview";
  currentLanguage: WorkspaceLanguage;
  content: string;
  supportsPreview: boolean;
  runResult: SandboxRunResult | null;
  retryStatus: string | null;
  onClose: () => void;
}

export interface WorkspaceEditorPaneProps {
  editorScrollRef: React.RefObject<HTMLDivElement | null>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  showDiff: boolean;
  diffLines: NumberedDiffLine[];
  lineCount: number;
  draftContent: string;
  citedRange: CitedRange | null;
  disabled: boolean;
  highlightedCitation: {
    artifactId: string;
    citationIndex: number;
    score: number;
  } | null;
  selection: SelectionRange | null;
  onClearHighlightedCitation?: () => void;
  onClearSelection: () => void;
  onDraftChange: (value: string) => void;
  onSelectText: () => void;
}

export interface WorkspaceToolbarProps {
  activeArtifact: WorkspaceArtifact | null;
  effectiveDraft: LiveCanvasDraft | null;
  isStreaming: boolean;
  isDirty: boolean;
  showDiff: boolean;
  copied: boolean;
  isEditingTitle: boolean;
  titleInput: string;
  currentLanguage: WorkspaceLanguage;
  modeLabel: string;
  modeTitle?: string;
  isExecutable: boolean;
  hasFixHandler: boolean;
  autoFixEnabled: boolean;
  supportsPreview: boolean;
  hasRunResult: boolean;
  outputTab: "none" | "console" | "preview";
  activeRunId: string | null;
  toolchainInfo?: SandboxToolchainInfo;
  extraToolbarActions?: React.ReactNode;
  onStartEditTitle: () => void;
  onTitleInputChange: (value: string) => void;
  onTitleCommit: () => void;
  onLanguageChange: (lang: WorkspaceLanguage) => void;
  onVersionChange: (version: number) => void;
  onRunOrStop: () => void;
  onToggleAutoFix: () => void;
  onToggleTab: (tab: "console" | "preview") => void;
  onToggleDiff: () => void;
  onSaveVersion: () => void;
  onCopy: () => void;
}

export interface WorkspaceTabBarProps {
  artifacts: WorkspaceArtifact[];
  activeArtifactId: string | undefined;
  isDirty: boolean;
  onSelectArtifact: (id: string) => void;
  onDeleteArtifact: (id: string) => void;
  onCreateBlankFile: () => void;
  onCloseWorkspace: () => void;
}

export interface WorkspaceOutputDrawerProps {
  outputTab: "console" | "preview";
  currentLanguage: WorkspaceLanguage;
  content: string;
  supportsPreview: boolean;
  runResult: SandboxRunResult | null;
  retryStatus: string | null;
  onClose: () => void;
  onExpandedChange?: (expanded: boolean) => void;
}

export interface UseWorkspaceSandboxParams {
  sessionId: string;
  currentLanguage: WorkspaceLanguage;
  isExecutable: boolean;
  isStreaming: boolean;
  hasLiveDraft: boolean;
  draftContent: string;
  onDraftContentChange: (next: string) => void;
  onCommitVersion: (
    content: string,
    source: ArtifactVersion["source"],
    summary: string,
  ) => void;
  onOpenConsole: () => void;
  onRequestSandboxFix?: (
    prompt: string,
    signal?: AbortSignal,
  ) => Promise<string | null>;
}

// ============================================================================
// RAG & CITATIONS
// ============================================================================

export type RagScope = "session" | "library";
export type RagSourceKind = "html" | "image" | "audio" | "canvas" | "file";

export interface RagCitation {
  citationIndex: number;
  docId: string;
  artifactId?: string;
  title: string;
  chunkIndex: number;
  text: string;
  score: number;
}

export interface HighlightedCitation {
  artifactId: string;
  citationIndex: number;
  title: string;
  text: string;
  chunkIndex: number;
  score: number;
  nonce: number;
}

export interface RagDocument {
  id: string;
  sessionId: string | null;
  scope: RagScope;
  title: string;
  sourceKind: RagSourceKind;
  artifactId?: string;
  chunkCount: number;
  updatedAt: number;
}

export interface RagChunk {
  id: string;
  docId: string;
  sessionId: string | null;
  scope: RagScope;
  title: string;
  chunkIndex: number;
  text: string;
  embedding?: Float32Array | number[];
}

export type SearchStatus = "idle" | "searching" | "completed" | "error";

export interface ChunkTextOptions {
  maxChunkSize?: number;
  overlapSize?: number;
  minPackLength?: number;
}

export interface BuildRagChunksInput {
  docId: string;
  sessionId: string | null;
  scope: RagScope;
  title: string;
  content: string;
  options?: ChunkTextOptions;
}

export interface EmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>;
}

export interface RetrievedChunk {
  chunk: RagChunk;
  citationIndex: number;
  score: number;
}

export interface IndexDocumentInput {
  id: string;
  sessionId: string | null;
  scope: RagScope;
  title: string;
  sourceKind: RagSourceKind;
  content: string;
  artifactId?: string;
  chunkOptions?: ChunkTextOptions;
  embeddingProvider?: EmbeddingProvider;
}

// ============================================================================
// ENGINE, PROVIDERS & PERSONAS
// ============================================================================

export type ProviderType =
  "ollama" | "lm-studio" | "openai-compatible" | "gemini";

export interface ProviderConfig {
  baseUrl: string;
  encryptedApiKey?: string;
}

export interface EngineSettings {
  currentProvider: ProviderType;
  providers: Record<ProviderType, ProviderConfig>;
}

export interface SystemProfile {
  id: string;
  label: string;
  icon: string; // Stored as a generic literal matching key mapping dictionaries
  prompt: string;
  isSystemDefault?: boolean;
}

// ============================================================================
// UI COMPONENT PROPS & ONBOARDING
// ============================================================================

export type SettingsTab = "engine" | "appearance" | "personas";
export type OnboardingStep = "intro" | "setup" | "done";

export interface HeaderProps {
  isSidebarOpen: boolean;
  setIsSidebarOpen: (open: boolean) => void;
}

export interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  sessions: ChatSession[];
  currentSessionId: string | null;
  onSelectSession: (id: string) => void;
  onSelectArtifact?: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onNewChat: () => void;
}

export interface MessageFormProps {
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onImportClick?: () => void;
}

export interface PromptOptionsProps {
  activeTab: "dynamic" | "generic";
  setActiveTab: (tab: "dynamic" | "generic") => void;
  dynamicSuggestedPrompts: string[];
  onSubmit: (promptText: string) => void;
}

export interface ResponseTuningPopoverProps {
  idx: number;
  isTuning: boolean;
  popoverDirection: "above" | "below";
  popoverRef: React.RefObject<HTMLDivElement | null>;
  values: TuningOverrides;
  onChange: (next: TuningOverrides) => void;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onRegenerate: () => void;
}

export interface ObservedItemProps {
  msg: ChatDisplayMessage;
  idx: number;
  isLoading: boolean;
  isSplitPane?: boolean;
  onUpdateUserMessage?: (index: number, newContent: string) => void;
  activeArtifactAction?: string | null;
  onOpenArtifact?: (summary: string) => void;
  onSelectCitation?: (citationIndex: number) => void;
  onRegenerateFromCheckpoint?: (
    index: number,
    overrides: TuningOverrides,
  ) => void;
  sessionArtifactSummary?: string | null;
}

export interface ChatWindowProps {
  messages: ChatDisplayMessage[];
  isLoading: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onUpdateUserMessage?: (index: number, newContent: string) => void;
  onRegenerateFromCheckpoint?: (
    index: number,
    overrides: TuningOverrides,
  ) => void;
  forceWorkspaceOpen?: boolean;
  inspectedArtifactId?: string | null;
  onCloseWorkspaceInspect?: () => void;
}

export interface WorkspaceCanvasProps {
  sessionId: string;
  artifacts: WorkspaceArtifact[];
  activeArtifactId: string | null;
  isStreaming?: boolean;
  liveDraft?: LiveCanvasDraft | null;
  highlightedCitation?: HighlightedCitation | null;
  onClearHighlightedCitation?: () => void;
  onSelectArtifact: (id: string) => void;
  onCreateArtifact: (
    title?: string,
    language?: string,
    content?: string,
  ) => void;
  onUpdateArtifact: (updated: WorkspaceArtifact) => void;
  onDeleteArtifact: (id: string) => void;
  onSelectionChange?: (selection: SelectionRange | null) => void;
  onCloseWorkspace: () => void;
  extraToolbarActions?: React.ReactNode;
  onRequestSandboxFix?: (
    prompt: string,
    signal?: AbortSignal,
  ) => Promise<string | null>;
}

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export interface WelcomeModalProps {
  onComplete: () => void;
}

export interface LoadingDotsProps {
  className?: string;
  dotClassName?: string;
}

// ============================================================================
// SANDBOX & EXECUTION (re-exported from src/shared/types.ts)
// ============================================================================
export type {
  SandboxLanguage,
  SandboxExecutionMode,
  SandboxErrorKind,
  SandboxToolchainInfo,
  SandboxRunRequest,
  SandboxRunResult,
  SandboxRetryAttempt,
  SandboxRetryOutcome,
} from "../../../shared/types";

export const LANGUAGE_EXECUTION_MODE: Record<
  WorkspaceLanguage,
  SandboxExecutionMode
> = {
  python: "executable",
  javascript: "executable",
  typescript: "executable",
  rust: "executable",
  go: "executable",
  sql: "executable",

  bash: "non-executable",
  json: "non-executable",

  html: "previewable",
  css: "previewable",
  markdown: "previewable",
  jsx: "previewable",
  tsx: "previewable",
};

export function isHostExecutableLanguage(
  language: string,
): language is import("../../../shared/types").SandboxLanguage {
  return (
    language in LANGUAGE_EXECUTION_MODE &&
    LANGUAGE_EXECUTION_MODE[language as WorkspaceLanguage] === "executable"
  );
}
