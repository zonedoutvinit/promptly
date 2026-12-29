//src/renderer/src/service/inference.ts
import {
  ChatMessage,
  ChatSession,
  ModelCapability,
  ProviderType,
  StreamingConfig,
  WorkspaceArtifact,
  WorkspacePayloadContext,
  WorkspaceStateSlice,
} from "@renderer/types";
import { decryptKey } from "@renderer/utils/crypto";
import { getImageAttachment, saveSession } from "@renderer/utils/db";
import { WORKSPACE_SYSTEM_DIRECTIVE } from "@renderer/utils/workspaceHelpers";

// ================= ADVANCED TELEMETRY PAYLOAD COMPILER =================
export const DEFAULT_SYSTEM_PROMPT =
  "You are an expert AI assistant. Provide precise, technical answers using clear Markdown hierarchy. Be direct, minimize conversational filler, and strictly follow all user constraints.";

export const compileTelemetryPayload = (
  messages: ChatMessage[],
  webContext?: string,
  workspaceContext?: WorkspacePayloadContext,
) => {
  const isWorkspaceActive = Boolean(workspaceContext?.enabled);

  // 1. Replace default system prompt when Workspace Mode is active
  const systemContent = isWorkspaceActive
    ? workspaceContext?.systemDirective || DEFAULT_SYSTEM_PROMPT
    : DEFAULT_SYSTEM_PROMPT;

  const systemContextFrame = [
    {
      role: "system" as const,
      content: systemContent,
    },
  ];

  // 2. Web Search Context Packaging
  const webSearchFrame = webContext
    ? [
        {
          role: "system" as const,
          content: webContext,
        },
      ]
    : [];

  // 3. Pinned Context De-duplication Logic
  const pinnedMessages = messages.filter(
    (msg) => msg.isPinned && !msg.isPruned,
  );
  const uniquePinnedMap = new Map<string, ChatMessage>();

  pinnedMessages.forEach((msg) => {
    // Generate a localized string footprint signature (first 50 chars normalized)
    const fingerprint = msg.content
      .slice(0, 50)
      .toLowerCase()
      .replace(/\s+/g, "")
      .trim();
    // Overwrite earlier matches to guarantee retention of freshest context versions
    uniquePinnedMap.set(fingerprint, msg);
  });

  const MAX_ALLOWED_PINS = 5;
  const compiledPinnedContext = Array.from(uniquePinnedMap.values())
    .slice(-MAX_ALLOWED_PINS)
    .map((msg) => ({
      role: "system" as const,
      content: `[STATIC ANCHOR CONTEXT - ORIGINAL ROLE: ${msg.role.toUpperCase()}]\n${msg.content}\n[END ANCHOR]`,
    }));

  // 4. Fluid Conversational Extraction
  const conversationalHistory = messages.filter(
    (msg) => !msg.isPinned && !msg.isPruned,
  );
  const explicitHistoryTurnLimit = 8;
  const MAX_CONVERSATIONAL_CHAR_LIMIT = 8000;

  const compiledHistoryContext = conversationalHistory
    .slice(-explicitHistoryTurnLimit)
    .map(({ role, content }, index, arr) => {
      let preparedContent = content;

      if (preparedContent.length > MAX_CONVERSATIONAL_CHAR_LIMIT) {
        const head = preparedContent.slice(0, 2500);
        const tail = preparedContent.slice(-2500);
        preparedContent = `${head}\n\n[... TELEMETRY NOTICE: Data stream center-truncated ...]\n\n${tail}`;
      }

      // Enrich ONLY the latest user message with active workspace file/selection context
      const isLastMessage = index === arr.length - 1;
      if (isWorkspaceActive && isLastMessage && role === "user") {
        const file = workspaceContext?.activeFile;
        if (file) {
          const selectionPart = workspaceContext?.selection
            ? `\n[USER SELECTED LINES ${workspaceContext.selection.startLine}-${workspaceContext.selection.endLine}]:\n\`\`\`${file.language}\n${workspaceContext.selection.selectedText}\n\`\`\`\n`
            : "";

          preparedContent = `[ACTIVE WORKSPACE FILE: "${file.title}" | Language: ${file.language}]\n\`\`\`${file.language}\n${file.content}\n\`\`\`${selectionPart}\nUser Request: ${preparedContent}`;
        } else {
          preparedContent = `[WORKSPACE MODE: No active file open yet. Create one with <artifact_create>.]\n\nUser Request: ${preparedContent}`;
        }
      }

      return { role, content: preparedContent };
    });

  // 5. Dynamic Recency Behavioral Reminder (skip in Workspace Mode so XML formatting isn't distracted)
  if (
    !isWorkspaceActive &&
    compiledHistoryContext.length >= explicitHistoryTurnLimit
  ) {
    compiledHistoryContext.splice(compiledHistoryContext.length - 1, 0, {
      role: "system" as const,
      content: `[RECALL: Continue analyzing your response with logical, step-by-step reasoning.]`,
    });
  }

  // 6. Build Unified Execution Payload Array
  // Order: System Prompt -> Web Search Context -> Pinned Messages -> Conversation History
  return [
    ...systemContextFrame,
    ...webSearchFrame,
    ...compiledPinnedContext,
    ...compiledHistoryContext,
  ];
};

// Helper to build WorkspacePayloadContext from store state
export const getWorkspacePayloadContext = (
  get: () => WorkspaceStateSlice,
): WorkspacePayloadContext => {
  const state = get();
  const enabled = Boolean(state.workspaceEnabled);
  if (!enabled) {
    return { enabled: false };
  }

  const artifacts: WorkspaceArtifact[] = state.artifacts || [];
  const activeArtifact =
    artifacts.find((a) => a.id === state.activeArtifactId) ||
    artifacts[0] ||
    null;

  return {
    enabled: true,
    systemDirective: WORKSPACE_SYSTEM_DIRECTIVE,
    activeFile: activeArtifact
      ? {
          title: activeArtifact.title,
          language: activeArtifact.language,
          content: activeArtifact.content,
        }
      : null,
    selection: state.activeWorkspaceSelection || null,
  };
};

export const blobToBase64Raw = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export const buildMultimodalMessages = async (
  history: ChatMessage[],
  webContext: string | undefined,
  workspaceContext: ReturnType<typeof getWorkspacePayloadContext>,
  options: { isOllama: boolean; supportsVision: boolean },
): Promise<Array<Record<string, any>>> => {
  const baseMessages = compileTelemetryPayload(
    history,
    webContext,
    workspaceContext,
  ) as Array<Record<string, any>>;

  if (!options.supportsVision) {
    return baseMessages;
  }

  // Map attachmentIds from user messages in history onto compiled messages
  const userMessagesWithAttachments = history.filter(
    (m) => m.role === "user" && m.attachmentIds && m.attachmentIds.length > 0,
  );
  if (userMessagesWithAttachments.length === 0) {
    return baseMessages;
  }

  let attachmentCursor = 0;

  return Promise.all(
    baseMessages.map(async (msg) => {
      if (msg.role !== "user") return msg;

      const sourceMsg = userMessagesWithAttachments[attachmentCursor];
      if (!sourceMsg) return msg;
      attachmentCursor += 1;

      const ids = sourceMsg.attachmentIds ?? [];
      if (ids.length === 0) return msg;

      const records = await Promise.all(
        ids.map((id) => getImageAttachment(id).catch(() => undefined)),
      );
      const validRecords = records.filter((r): r is NonNullable<typeof r> =>
        Boolean(r && r.blob),
      );
      if (validRecords.length === 0) return msg;

      const base64List = await Promise.all(
        validRecords.map((r) => blobToBase64Raw(r.blob)),
      );

      if (options.isOllama) {
        return {
          ...msg,
          images: base64List,
        };
      }

      // OpenAI-compatible (LM Studio, OpenAI API, Gemini OpenAI-compat endpoint)
      const textContent =
        typeof msg.content === "string" && msg.content.trim()
          ? msg.content
          : "Describe this image.";

      const parts: Array<Record<string, any>> = [
        { type: "text", text: textContent },
        ...validRecords.map((rec, idx) => ({
          type: "image_url",
          image_url: {
            url: `data:${rec.mimeType || "image/png"};base64,${base64List[idx]}`,
          },
        })),
      ];

      return {
        ...msg,
        content: parts,
      };
    }),
  );
};

export const executeStreamingInference = async ({
  sessionId,
  historyForTelemetry,
  controller,
  get,
  set,
  overrides,
  webContext,
}: StreamingConfig) => {
  const {
    model,
    settings,
    modelCapabilities = [],
    modelCapabilitiesCache = {},
  } = get();
  const provider = settings.currentProvider;
  const config = settings.providers[provider];

  const effectiveCaps =
    modelCapabilities.length > 0
      ? modelCapabilities
      : (modelCapabilitiesCache[`${provider}:${model}`] ?? []);
  const supportsVision = effectiveCaps.includes("vision");

  let wasAborted = false;

  try {
    // 1. Setup Request Authorization & Routing
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (config.encryptedApiKey) {
      const activeKey = await decryptKey(config.encryptedApiKey);
      if (activeKey) headers["Authorization"] = `Bearer ${activeKey}`;
    }

    const isOllama = provider === "ollama";
    const isGemini = provider === "gemini";
    const targetUrl = isOllama
      ? `${config.baseUrl}/api/chat`
      : isGemini
        ? "https://generativelanguage.googleapis.com/v1beta/openai/v1/chat/completions"
        : `${config.baseUrl}/v1/chat/completions`;

    // 2. Assemble Provider-Specific Payloads (with Workspace Context + Vision Blobs)
    const workspaceContext = getWorkspacePayloadContext(get);
    const compiledMessages = await buildMultimodalMessages(
      historyForTelemetry,
      webContext,
      workspaceContext,
      { isOllama, supportsVision },
    );

    const payload: Record<string, any> = {
      model,
      messages: compiledMessages,
      stream: true,
    };

    if (overrides) {
      if (isOllama) {
        payload.options = {
          temperature: overrides.temperature,
          top_p: overrides.topP,
          frequency_penalty: overrides.frequencyPenalty,
          presence_penalty: overrides.presencePenalty,
        };
      } else {
        payload.temperature = overrides.temperature;
        payload.top_p = overrides.topP;
        if (!isGemini) {
          payload.frequency_penalty = overrides.frequencyPenalty;
          payload.presence_penalty = overrides.presencePenalty;
        }
      }
    }

    const response = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok || !response.body)
      throw new Error("Engine generation failure");

    // 3. Process Stream Reader Loop
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let textAccumulator = "";
    let thinkingAccumulator = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      const lines = decoder.decode(value, { stream: true }).split("\n");

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        try {
          let hasUpdate = false;
          if (isOllama) {
            const parsed = JSON.parse(trimmed);
            if (parsed.message?.content) {
              textAccumulator += parsed.message.content;
              hasUpdate = true;
            }
            if (parsed.message?.thinking) {
              thinkingAccumulator += parsed.message.thinking;
              hasUpdate = true;
            }
            if (!hasUpdate) continue;
          } else {
            if (!trimmed.startsWith("data: ")) continue;
            const rawJson = trimmed.replace(/^data:\s*/, "");
            if (rawJson === "[DONE]") continue;

            const contentChunk =
              JSON.parse(rawJson).choices?.[0]?.delta?.content;
            if (contentChunk) {
              textAccumulator += contentChunk;
              hasUpdate = true;
            }
            if (!hasUpdate) continue;
          }

          // Centralized reactive state projection
          set((state) => {
            const updatedSessions = state.sessions.map((s: ChatSession) => {
              if (s.id !== sessionId) return s;
              const history = [...s.messages];
              if (history.length > 0) {
                const existingLast = history[history.length - 1];
                history[history.length - 1] = {
                  ...existingLast,
                  content: textAccumulator,
                  thinking: thinkingAccumulator,
                  timestamp: Date.now(),
                  isPinned: false,
                  isPruned: false,
                };
              }
              return { ...s, messages: history, updatedAt: Date.now() };
            });

            return {
              sessions: updatedSessions,
              messages:
                state.currentSessionId === sessionId
                  ? updatedSessions.find((s: ChatSession) => s.id === sessionId)
                      ?.messages || state.messages
                  : state.messages,
            };
          });
        } catch {
          /* Silent resilience for partial chunks */
        }
      }
    }

    // 4. Post-Stream Workspace Artifact / Patch Application
    let finalAssistantContent = textAccumulator;
    let artifactSummary: string | undefined;

    const latestUserPrompt =
      [...historyForTelemetry].reverse().find((m) => m.role === "user")
        ?.content || "";

    if (
      workspaceContext.enabled &&
      typeof get().applyModelWorkspaceOutput === "function" &&
      textAccumulator.trim()
    ) {
      const { cleanedChatText, appliedCount, failedPatches } =
        await get().applyModelWorkspaceOutput(
          textAccumulator,
          latestUserPrompt,
        );

      if (appliedCount > 0 || failedPatches > 0) {
        finalAssistantContent = cleanedChatText;

        const currentArtifacts = get().artifacts;
        const latestActive =
          currentArtifacts.find(
            (a: WorkspaceArtifact) => a.id === get().activeArtifactId,
          ) || currentArtifacts[currentArtifacts.length - 1];

        // Immediately sync artifacts & activeArtifactId so Canvas holds the committed item
        if (appliedCount > 0 && latestActive) {
          set((state) => ({
            artifacts:
              state.artifacts.length > 0 ? state.artifacts : currentArtifacts,
            activeArtifactId: latestActive.id,
            workspaceEnabled: true,
          }));
        }

        if (appliedCount > 0 && failedPatches === 0) {
          artifactSummary = latestActive
            ? `${latestActive.title} (v${latestActive.currentVersion})`
            : `Applied ${appliedCount} workspace update(s)`;
        } else if (appliedCount > 0 && failedPatches > 0) {
          artifactSummary = `${appliedCount} applied, ${failedPatches} search mismatch`;
        } else {
          artifactSummary = `Patch search didn't match file`;
        }
      }
    }

    // 5. Persistence Termination Sync
    const matchedSession = get().sessions.find(
      (s: ChatSession) => s.id === sessionId,
    );

    if (matchedSession) {
      const finalizedMessages = [...matchedSession.messages];
      if (finalizedMessages.length > 0) {
        const previousAssistant =
          finalizedMessages[finalizedMessages.length - 1];
        finalizedMessages[finalizedMessages.length - 1] = {
          ...previousAssistant,
          content: finalAssistantContent,
          thinking: thinkingAccumulator,
          citations: previousAssistant.citations,
          ...(artifactSummary ? { artifactSummary } : {}),
          timestamp: Date.now(),
        };
      }

      const finalSessionRecord: ChatSession = {
        ...matchedSession,
        messages: finalizedMessages,
        updatedAt: Date.now(),
      };

      const preservedArtifacts = get().artifacts;
      const preservedActiveId = get().activeArtifactId;

      await saveSession(finalSessionRecord);
      await get().loadSessionsFromStorage();

      set((state) => ({
        messages:
          state.currentSessionId === sessionId
            ? finalizedMessages
            : state.messages,
        artifacts:
          state.artifacts.length > 0 ? state.artifacts : preservedArtifacts,
        activeArtifactId: state.activeArtifactId ?? preservedActiveId,
      }));
    }
  } catch (error: any) {
    if (error?.name === "AbortError") {
      wasAborted = true;
      console.log("Stream connection client terminated.");
    } else {
      console.log(`Pipeline failure: ${error}`);
    }
  } finally {
    // 6. Atomic Global Cleanup Guarantee
    set((state) => {
      const controllers = { ...state.abortControllers };
      delete controllers[sessionId];
      return {
        abortControllers: controllers,
        ...(state.currentSessionId === sessionId ? { isLoading: false } : {}),
      };
    });
    void wasAborted;
  }
};

export const inferFallbackCapabilities = (
  provider: ProviderType,
  modelName: string,
): ModelCapability[] => {
  const lower = modelName.toLowerCase();
  const caps: ModelCapability[] = ["completion"];

  if (provider === "gemini") {
    if (lower.startsWith("gemini")) {
      caps.push("tools", "vision");
      if (lower.includes("2.5") || lower.includes("3")) {
        caps.push("thinking");
      }
    }
    return caps;
  }

  // Conservative defaults for OpenAI-compatible / LM Studio
  if (lower.includes("vision") || lower.includes("vl")) {
    caps.push("vision");
  }
  return caps;
};
