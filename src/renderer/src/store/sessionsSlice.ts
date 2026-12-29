//src/renderer/src/store/sessionsSlice.ts
import { executeStreamingInference } from "@renderer/service/inference";
import type {
  AppSlice,
  ChatMessage,
  ChatSession,
  ChatState,
  RagCitation,
  WorkspaceArtifact,
} from "../types";
import {
  deleteArtifactFromDB,
  deleteRagDocumentFromDB,
  deleteSessionFromDB,
  getAllSessions,
  getArtifactsBySession,
  getImageAttachment,
  getRagDocumentsForContext,
  saveImageAttachment,
  saveSession,
} from "@renderer/utils/db";
import { formatSearchResults, searchWeb } from "@renderer/service/webSearch";
import {
  formatRetrievedContext,
  retrieveRelevantChunks,
} from "@renderer/rag/retriever";

export type SessionsSlice = Pick<
  ChatState,
  | "sessions"
  | "currentSessionId"
  | "messages"
  | "isLoading"
  | "abortControllers"
  | "createNewSession"
  | "selectSession"
  | "deleteSession"
  | "sendMessage"
  | "stopGeneration"
  | "loadSessionsFromStorage"
  | "toggleMessagePin"
  | "toggleMessagePrune"
  | "getContextWindowLimit"
  | "onUpdateUserMessage"
  | "onRegenerateFromCheckpoint"
>;

export const createSessionsSlice: AppSlice<SessionsSlice> = (set, get) => ({
  sessions: [],
  currentSessionId: null,
  messages: [],
  isLoading: false,
  abortControllers: {},

  createNewSession: () => {
    const { currentSessionId, messages, artifacts, clearPendingAttachments } =
      get();
    const isUnpersistedDraft =
      messages.length === 0 &&
      (!currentSessionId || currentSessionId.startsWith("draft-"));

    if (isUnpersistedDraft) {
      // Discard any unchatted draft artifacts from DB/RAG before resetting
      for (const art of artifacts) {
        void deleteArtifactFromDB(art.id).catch(() => {});
        void deleteRagDocumentFromDB(`artifact-${art.id}`).catch(() => {});
      }
      // Discard unreferenced draft image attachments
      void clearPendingAttachments?.(true);
    } else {
      void clearPendingAttachments?.(false);
    }

    set({
      currentSessionId: null,
      messages: [],
      artifacts: [],
      activeArtifactId: null,
      workspaceEnabled: false,
      isLoading: false,
      pendingAttachments: [],
    });
  },

  selectSession: (id: string) => {
    const target = get().sessions.find((s) => s.id === id);
    if (target) {
      // If the session has a model saved, use it; otherwise fallback safely
      const sessionModel =
        target.model || get().model || get().availableModels[0];

      void get().clearPendingAttachments?.(true);

      set({
        currentSessionId: id,
        messages: target.messages,
        model: sessionModel,
        isLoading: !!get().abortControllers[id],
        // Close Canvas by default when switching to a session; user can reopen via toggle or file badge
        workspaceEnabled: false,
        artifacts: [],
        activeArtifactId: null,
        activeWorkspaceSelection: null,
        pendingAttachments: [],
      });

      // Preload that session's artifacts in the background so they're ready if opened
      if (typeof get().loadArtifactsForSession === "function") {
        void get().loadArtifactsForSession(id);
      }

      if (typeof get().loadSessionAttachments === "function") {
        void get().loadSessionAttachments(id);
      }
    }
  },

  deleteSession: async (id: string) => {
    // 1. Delete all workspace artifacts tied to this session from IndexedDB
    const sessionArtifacts =
      get().currentSessionId === id
        ? get().artifacts
        : typeof getArtifactsBySession === "function"
          ? await getArtifactsBySession(id)
          : [];

    if (
      sessionArtifacts.length > 0 &&
      typeof deleteArtifactFromDB === "function"
    ) {
      await Promise.all(
        sessionArtifacts.map((artifact: WorkspaceArtifact) =>
          deleteArtifactFromDB(artifact.id),
        ),
      );
    }

    // 2. Revoke in-memory object URLs for this session's image attachments
    get().revokeSessionAttachmentUrls?.(id);

    // 3. Delete the chat session itself (cascades artifacts, session RAG, and image_attachments)
    await deleteSessionFromDB(id);
    await get().loadSessionsFromStorage();

    // 4. Reset active session & Canvas state if the deleted session was open
    if (get().currentSessionId === id) {
      set(() => ({
        currentSessionId: null,
        messages: [],
        pendingAttachments: [],
        workspaceEnabled: false,
        artifacts: [],
        activeArtifactId: null,
        activeWorkspaceSelection: null,
        search: {
          enabled: false,
          maxResults: 3,
          status: "idle",
        },
      }));
    }
  },

  sendMessage: async (content: string) => {
    const {
      model,
      messages,
      isLoading,
      currentSessionId,
      search,
      pendingAttachments,
      sessionAttachments,
    } = get();

    if (
      !model ||
      isLoading ||
      (!content.trim() && pendingAttachments.length === 0)
    ) {
      return;
    }

    const sessionId = currentSessionId || crypto.randomUUID();
    const controller = new AbortController();

    // Promote any "draft" attachment records in IndexedDB to the real sessionId
    const messageAttachmentIds = pendingAttachments.map((a) => a.id);
    const nextSessionAttachments = { ...sessionAttachments };

    if (pendingAttachments.length > 0) {
      await Promise.all(
        pendingAttachments.map(async (meta) => {
          if (meta.sessionId !== sessionId) {
            const existingRecord = await getImageAttachment(meta.id);
            if (existingRecord) {
              await saveImageAttachment({
                ...existingRecord,
                sessionId,
              });
            }
            nextSessionAttachments[meta.id] = {
              ...meta,
              sessionId,
            };
          }
        }),
      );
    }

    const existingSession = get().sessions.find((s) => s.id === sessionId);
    const mergedSessionAttachmentIds = Array.from(
      new Set([
        ...(existingSession?.attachmentIds || []),
        ...messageAttachmentIds,
      ]),
    );

    const updatedMessagesWithUser: ChatMessage[] = [
      ...messages,
      {
        role: "user",
        content,
        timestamp: Date.now(),
        isPinned: false,
        isPruned: false,
        attachmentIds:
          messageAttachmentIds.length > 0 ? messageAttachmentIds : undefined,
      },
    ];

    const initialTitle = !currentSessionId
      ? content.trim()
        ? content.length > 26
          ? `${content.slice(0, 24)}...`
          : content
        : "Image Attachment"
      : existingSession?.title || "Active Discussion";

    // --- WEB SEARCH + LOCAL RAG INTERCEPTION ---
    let injectedWebContext: string | undefined = undefined;
    let injectedRagContext: string | undefined = undefined;
    let ragCitations: RagCitation[] = [];

    if (search?.enabled && content.trim()) {
      set((state) => ({ search: { ...state.search, status: "searching" } }));

      try {
        const results = await searchWeb(content, search.maxResults);

        if (results && results.length > 0) {
          injectedWebContext = formatSearchResults(results);
          set((state) => ({
            search: { ...state.search, status: "completed" },
          }));
        } else {
          set((state) => ({ search: { ...state.search, status: "idle" } }));
        }
      } catch (searchError) {
        console.error(
          "Context Injection RAG failed, proceeding gracefully:",
          searchError,
        );
        set((state) => ({ search: { ...state.search, status: "error" } }));
      }
    }

    if (content.trim()) {
      try {
        const [matchedChunks, contextDocs] = await Promise.all([
          retrieveRelevantChunks(content, {
            sessionId,
            topK: 4,
          }),
          getRagDocumentsForContext(sessionId),
        ]);

        if (matchedChunks.length > 0) {
          const docArtifactMap = new Map(
            contextDocs.map((d) => [d.id, d.artifactId]),
          );

          injectedRagContext = formatRetrievedContext(matchedChunks);
          ragCitations = matchedChunks.map((m) => ({
            citationIndex: m.citationIndex,
            docId: m.chunk.docId,
            artifactId: docArtifactMap.get(m.chunk.docId),
            title: m.chunk.title,
            chunkIndex: m.chunk.chunkIndex,
            text: m.chunk.text,
            score: m.score,
          }));
        }
      } catch (ragError) {
        console.error(
          "Local RAG retrieval failed, proceeding gracefully:",
          ragError,
        );
      }
    }

    const assistantPlaceholder: ChatMessage = {
      role: "assistant",
      content: "",
      thinking: "",
      timestamp: Date.now(),
      isPinned: false,
      isPruned: false,
      citations: ragCitations.length > 0 ? ragCitations : undefined,
    };

    const transientSessionRecord: ChatSession = {
      id: sessionId,
      title: initialTitle,
      model,
      attachmentIds: mergedSessionAttachmentIds,
      messages: [...updatedMessagesWithUser, assistantPlaceholder],
      updatedAt: Date.now(),
    };

    // STABILITY ENHANCEMENT: Commit session shell atomic write before execution pipeline starts
    await saveSession(transientSessionRecord);
    await get().loadSessionsFromStorage();

    set((state) => ({
      currentSessionId: sessionId,
      messages: transientSessionRecord.messages,
      pendingAttachments: [],
      sessionAttachments: nextSessionAttachments,
      isLoading: true,
      abortControllers: {
        ...state.abortControllers,
        [sessionId]: controller,
      },
    }));

    const combinedContext =
      [injectedRagContext, injectedWebContext]
        .filter(Boolean)
        .join("\n\n---\n\n") || undefined;

    try {
      await executeStreamingInference({
        sessionId,
        historyForTelemetry: updatedMessagesWithUser,
        controller,
        get,
        set,
        webContext: combinedContext,
      });
    } catch (inferenceError) {
      console.error("Streaming inference execution error:", inferenceError);
    } finally {
      set((state) => ({
        search: { ...state.search, status: "idle" },
      }));
    }
  },

  stopGeneration: (id?: string) => {
    const { abortControllers, currentSessionId, sessions } = get();
    const targetId = id || currentSessionId;
    if (!targetId) return;

    const controller = abortControllers[targetId];
    if (controller) {
      controller.abort();

      const match = sessions.find((s) => s.id === targetId);
      const activeTitle = match?.title || "Active Discussion";

      const finalSessionRecord: ChatSession = {
        id: targetId,
        title: activeTitle,
        model: match?.model || get().model,
        messages: match?.messages || [],
        updatedAt: Date.now(),
      };

      saveSession(finalSessionRecord).then(() =>
        get().loadSessionsFromStorage(),
      );

      set((state) => {
        const newControllers = { ...state.abortControllers };
        delete newControllers[targetId];

        return {
          abortControllers: newControllers,
          // Only switch off loading indicator if we stopped the chat the user is actively viewing
          ...(state.currentSessionId === targetId ? { isLoading: false } : {}),
        };
      });
    }
  },

  loadSessionsFromStorage: async () => {
    const sessions = await getAllSessions();
    set({ sessions });
  },

  toggleMessagePin: async (index: number) => {
    const { messages, currentSessionId, sessions } = get();
    if (!currentSessionId) return;

    const targetHistory = [...messages];
    if (!targetHistory[index]) return;

    const isAttemptingToPin = !targetHistory[index].isPinned;

    if (isAttemptingToPin) {
      // Count current unique active pins in this session
      const activePins = targetHistory.filter(
        (msg) => msg.isPinned && !msg.isPruned,
      );
      const uniquePinSignatures = new Set(
        activePins.map((msg) =>
          msg.content.slice(0, 50).toLowerCase().replace(/\s+/g, "").trim(),
        ),
      );

      if (uniquePinSignatures.size >= 5) {
        // You can substitute this with a custom toast component event trigger if your UI uses one
        alert(
          "Context Budget Limit: You can only pin up to 5 unique anchor contexts per session to prevent engine memory issues.",
        );
        return;
      }
    }

    // Decoupled: Atomically toggle ONLY this specific message target
    targetHistory[index] = {
      ...targetHistory[index],
      isPinned: isAttemptingToPin,
    };

    set({ messages: targetHistory });
    const match = sessions.find((s) => s.id === currentSessionId);
    if (match) {
      const updatedSession = {
        ...match,
        messages: targetHistory,
        updatedAt: Date.now(),
      };
      await saveSession(updatedSession);
      await get().loadSessionsFromStorage();
    }
  },

  toggleMessagePrune: async (index: number) => {
    const { messages, currentSessionId, sessions } = get();
    if (!currentSessionId) return;

    const targetHistory = [...messages];
    if (!targetHistory[index]) return;

    targetHistory[index] = {
      ...targetHistory[index],
      isPruned: !targetHistory[index].isPruned,
    };

    set({ messages: targetHistory });
    const match = sessions.find((s) => s.id === currentSessionId);
    if (match) {
      const updatedSession = {
        ...match,
        messages: targetHistory,
        updatedAt: Date.now(),
      };
      await saveSession(updatedSession);
      await get().loadSessionsFromStorage();
    }
  },

  getContextWindowLimit: (): number => {
    const { model, settings } = get();

    // 1. Normalize the model string for foolproof matching
    const modelKey = (model || "").toLowerCase();
    const provider = (settings?.currentProvider || "").toLowerCase();

    // 2. Premium Cloud Provider Overrides
    if (provider === "gemini") {
      if (modelKey.includes("pro")) return 2097152; // Gemini Pro supports 2M tokens
      return 1048576; // Gemini Flash standard fallback (1M tokens)
    }
    if (provider === "openai") {
      if (modelKey.includes("gpt-4o")) return 128000;
      return 16384;
    }

    // 3. Explicit Context Window Token Overrides (Check these first!)
    if (modelKey.includes("128k")) return 128000;
    if (modelKey.includes("64k")) return 64000;
    if (modelKey.includes("32k")) return 32768;
    if (modelKey.includes("16k")) return 16384;
    if (modelKey.includes("8k")) return 8192;

    // 4. Fallback Base Architectures (Mapping parameter sizes to their default contexts)
    if (modelKey.includes("phi3") || modelKey.includes("phi-3")) {
      if (modelKey.includes("128k")) return 128000;
      return 4096; // Standard Phi-3 mini baseline
    }

    // Llama 3 / 3.1 baselines
    if (modelKey.includes("llama3") || modelKey.includes("llama-3")) {
      return 8192; // Default Llama 3 native token window cap
    }

    // Small/Tiny SLMs (Gemma 2B, Qwen 1.5B, DeepSeek 1.5B, etc.)
    if (
      modelKey.includes("1.5b") ||
      modelKey.includes("2b") ||
      modelKey.includes("gemma") ||
      modelKey.includes("qwen")
    ) {
      // Modern small models typically launch with 8k contexts natively now
      return 8192;
    }

    // 5. Ultimate baseline fallback if no keywords are matched
    return 4096;
  },

  onUpdateUserMessage: async (index: number, newContent: string) => {
    const { model, messages, isLoading, currentSessionId } = get();
    if (isLoading || !newContent.trim() || !currentSessionId) return;

    // 1. Guard rails: Ensure we are safely targeting a user message
    const targetUserIdx = messages[index].role === "user" ? index : index - 1;
    if (targetUserIdx < 0 || messages[targetUserIdx].role !== "user") return;

    const controller = new AbortController();
    const sessionId = currentSessionId;

    // 2. Truncate history *before* the edited message, preserving its attachmentIds
    const cleanHistory = messages.slice(0, targetUserIdx);
    const existingUserMessage = messages[targetUserIdx];
    const newUserMessage: ChatMessage = {
      role: "user",
      content: newContent,
      timestamp: Date.now(),
      isPinned: existingUserMessage.isPinned ?? false,
      isPruned: existingUserMessage.isPruned ?? false,
      attachmentIds: existingUserMessage.attachmentIds,
    };
    const updatedMessagesWithUser = [...cleanHistory, newUserMessage];

    // Keep session master attachment list in sync with remaining messages
    const retainedAttachmentIds = Array.from(
      new Set(updatedMessagesWithUser.flatMap((m) => m.attachmentIds || [])),
    );

    const transientSessionRecord: ChatSession = {
      id: sessionId,
      title:
        get().sessions.find((s) => s.id === sessionId)?.title ||
        "Active Discussion",
      model,
      attachmentIds: retainedAttachmentIds,
      messages: [
        ...updatedMessagesWithUser,
        {
          role: "assistant",
          content: "",
          thinking: "",
          timestamp: Date.now(),
          isPinned: false,
          isPruned: false,
        },
      ],
      updatedAt: Date.now(),
    };

    // 3. Perform I/O operations *before* switching state to eliminate layout flashing
    await saveSession(transientSessionRecord);
    await get().loadSessionsFromStorage();

    set((state) => {
      const updatedSessions = state.sessions.map((s) =>
        s.id === sessionId ? transientSessionRecord : s,
      );
      return {
        messages: transientSessionRecord.messages,
        sessions: updatedSessions,
        isLoading: true,
        abortControllers: {
          ...state.abortControllers,
          [sessionId]: controller,
        },
      };
    });

    // 4. Hand off directly to our core streaming orchestration pipeline
    await executeStreamingInference({
      sessionId,
      historyForTelemetry: updatedMessagesWithUser,
      controller,
      get,
      set,
    });
  },

  onRegenerateFromCheckpoint: async (
    index: number,
    overrides: {
      temperature: number;
      topP: number;
      frequencyPenalty: number;
      presencePenalty: number;
    },
  ) => {
    const { model, messages, isLoading, currentSessionId } = get();
    if (!model || isLoading || !currentSessionId) return;

    const targetUserIdx = messages[index].role === "user" ? index : index - 1;
    if (targetUserIdx < 0 || messages[targetUserIdx].role !== "user") return;

    // Truncate the thread history right after the user's setup prompt
    const controller = new AbortController();
    const cleanHistory = messages.slice(0, targetUserIdx + 1);
    const retainedAttachmentIds = Array.from(
      new Set(cleanHistory.flatMap((m) => m.attachmentIds || [])),
    );

    // Explicit closure lock for background checkpoint loop
    const sessionId = currentSessionId;

    const streamingHistory: ChatMessage[] = [
      ...cleanHistory,
      {
        role: "assistant",
        content: "",
        thinking: "",
        timestamp: Date.now(),
        isPinned: false,
        isPruned: false,
        ...overrides,
      },
    ];

    set((state) => {
      const updatedSessions = state.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              attachmentIds: retainedAttachmentIds,
              messages: streamingHistory,
              updatedAt: Date.now(),
            }
          : s,
      );
      return {
        messages: streamingHistory,
        sessions: updatedSessions,
        isLoading: true,
        abortControllers: {
          ...state.abortControllers,
          [sessionId]: controller,
        },
      };
    });

    // Hand off execution cleanly with structural configurations overrides
    await executeStreamingInference({
      sessionId,
      historyForTelemetry: cleanHistory,
      controller,
      get,
      set,
      overrides,
    });
  },
});
