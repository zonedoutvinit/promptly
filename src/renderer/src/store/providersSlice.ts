//src/renderer/src/store/providersSlice.ts
import { inferFallbackCapabilities } from "@renderer/service/inference";
import { decryptKey, encryptKey } from "@renderer/utils/crypto";
import { saveSession } from "@renderer/utils/db";
import type {
  AppSlice,
  ChatState,
  ModelCapability,
  ProviderConfig,
  ProviderType,
} from "../types";
import { getInitialSettings } from "./defaults";

export type ProvidersSlice = Pick<
  ChatState,
  | "model"
  | "availableModels"
  | "settings"
  | "modelCapabilities"
  | "modelCapabilitiesCache"
  | "isFetchingCapabilities"
  | "isFetchingModels"
  | "providerError"
  | "fetchModels"
  | "setModel"
  | "fetchModelCapabilities"
  | "setProvider"
  | "updateProviderConfig"
  | "testProviderConnection"
>;

export const createProvidersSlice: AppSlice<ProvidersSlice> = (set, get) => ({
  model: "",
  availableModels: [],
  settings: getInitialSettings(),
  modelCapabilities: [],
  modelCapabilitiesCache: {},
  isFetchingCapabilities: false,
  isFetchingModels: false,
  providerError: null,

  fetchModels: async () => {
    const { settings } = get();
    const provider = settings.currentProvider;
    const activeProviderConfig = settings.providers[provider];

    // 1. Decrypt API Key if present
    const rawApiKey = activeProviderConfig?.encryptedApiKey
      ? await decryptKey(activeProviderConfig.encryptedApiKey)
      : "";

    // 2. Provider-specific validation guards
    if (provider === "gemini" && (!rawApiKey || rawApiKey.trim() === "")) {
      set({
        availableModels: [],
        modelCapabilities: [],
        providerError: "API key is required for Google Gemini.",
        isFetchingModels: false,
      });
      return;
    }

    if (
      provider !== "gemini" &&
      (!activeProviderConfig?.baseUrl ||
        activeProviderConfig.baseUrl.trim() === "")
    ) {
      set({
        availableModels: [],
        modelCapabilities: [],
        providerError: "Base URL is required for this provider.",
        isFetchingModels: false,
      });
      return;
    }

    set({ isFetchingModels: true, providerError: null });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    try {
      let targetUrl = "";

      if (provider === "gemini") {
        targetUrl = "https://generativelanguage.googleapis.com/v1beta/models";
        headers["x-goog-api-key"] = rawApiKey;
      } else if (provider === "ollama") {
        // Ollama does not need Bearer auth headers by default
        targetUrl = `${activeProviderConfig.baseUrl.replace(/\/$/, "")}/api/tags`;
      } else {
        // Standard OpenAI-compatible endpoints
        if (rawApiKey) {
          headers["Authorization"] = `Bearer ${rawApiKey}`;
        }
        targetUrl = `${activeProviderConfig.baseUrl.replace(/\/$/, "")}/v1/models`;
      }

      const response = await fetch(targetUrl, { headers });

      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        throw new Error(
          `Server returned non-JSON response (Status: ${response.status}). Check if your Base URL is correct.`,
        );
      }

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({}));
        throw new Error(
          errorBody.error?.message ||
            `HTTP Error ${response.status}: Failed to reach provider endpoint.`,
        );
      }

      const data = await response.json();

      let models: string[] = [];
      if (provider === "ollama") {
        models = data.models?.map((m: any) => m.name) || [];
      } else {
        const rawList = Array.isArray(data.data)
          ? data.data
          : Array.isArray(data.models)
            ? data.models
            : [];

        models = rawList
          .map((m: any) => {
            const rawId = m.id || m.name || "";
            return rawId.replace(/^models\//, "");
          })
          .filter((id: string) => {
            if (!id) return false;

            if (provider === "gemini") {
              const lower = id.toLowerCase();
              const isNonLLM =
                lower.includes("embedding") ||
                lower.includes("imagen") ||
                lower.includes("image") ||
                lower.includes("robotics") ||
                lower.includes("computer-use") ||
                lower.includes("live") ||
                lower.includes("streaming") ||
                lower.includes("translate") ||
                lower.includes("tts") ||
                lower.includes("whisper") ||
                lower.includes("audio") ||
                lower.includes("aqa") ||
                lower.includes("veo");

              const isLLM =
                lower.startsWith("gemini") || lower.startsWith("gemma");

              return isLLM && !isNonLLM;
            }

            return true;
          });
      }

      set({ availableModels: models });

      const currentModel = get().model;
      const nextModel =
        models.length > 0 && (!currentModel || !models.includes(currentModel))
          ? models[0]
          : currentModel;

      if (nextModel && nextModel !== currentModel) {
        set({ model: nextModel });
      }

      if (nextModel) {
        void get().fetchModelCapabilities(nextModel);
      }
    } catch (err: any) {
      console.error("Could not fetch models:", err);
      set({
        availableModels: [],
        modelCapabilities: [],
        providerError: err.message || "Connection failed. Verify host address.",
      });
    } finally {
      set({ isFetchingModels: false });
    }
  },

  setModel: (model: string) => {
    set({ model });
    void get().fetchModelCapabilities(model);
    const { currentSessionId, sessions } = get();
    if (currentSessionId) {
      const currentSession = sessions.find((s) => s.id === currentSessionId);
      if (currentSession) {
        const updated = { ...currentSession, model, updatedAt: Date.now() };
        saveSession(updated).then(() => get().loadSessionsFromStorage());
      }
    }
  },

  fetchModelCapabilities: async (targetModel?: string) => {
    const { settings, model, modelCapabilitiesCache } = get();
    const provider = settings.currentProvider;
    const activeModel = targetModel ?? model;
    if (!activeModel) {
      set({ modelCapabilities: [], isFetchingCapabilities: false });
      return;
    }

    const cacheKey = `${provider}:${activeModel}`;
    if (modelCapabilitiesCache[cacheKey]) {
      set({
        modelCapabilities: modelCapabilitiesCache[cacheKey],
        isFetchingCapabilities: false,
      });
      return;
    }

    if (provider !== "ollama") {
      const inferred = inferFallbackCapabilities(provider, activeModel);
      set((state) => ({
        modelCapabilities: inferred,
        encryptKey,
        modelCapabilitiesCache: {
          ...state.modelCapabilitiesCache,
          [cacheKey]: inferred,
        },
        isFetchingCapabilities: false,
      }));
      return;
    }

    const baseUrl = settings.providers.ollama?.baseUrl?.replace(/\/$/, "");
    if (!baseUrl) {
      set({
        modelCapabilities: ["completion"],
        isFetchingCapabilities: false,
      });
      return;
    }

    set({ isFetchingCapabilities: true });
    try {
      const res = await fetch(`${baseUrl}/api/show`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: activeModel }),
      });

      let caps: ModelCapability[] = ["completion"];
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.capabilities) && data.capabilities.length > 0) {
          caps = data.capabilities;
        }
      }

      set((state) => ({
        modelCapabilities: caps,
        modelCapabilitiesCache: {
          ...state.modelCapabilitiesCache,
          [cacheKey]: caps,
        },
      }));
    } catch {
      set({ modelCapabilities: ["completion"] });
    } finally {
      set({ isFetchingCapabilities: false });
    }
  },

  setProvider: async (provider: ProviderType) => {
    const currentSettings = get().settings;
    const updatedSettings = {
      ...currentSettings,
      currentProvider: provider,
    };

    localStorage.setItem(
      "promptly_engine_settings",
      JSON.stringify(updatedSettings),
    );

    // Clear error and reset selections cleanly
    set({
      settings: updatedSettings,
      availableModels: [],
      model: "",
      providerError: null,
    });

    await get().fetchModels();
  },

  updateProviderConfig: async (
    provider: ProviderType,
    config: Partial<ProviderConfig>,
    rawKey?: string,
  ) => {
    const currentSettings = get().settings;
    let encryptedApiKey =
      config.encryptedApiKey ||
      currentSettings.providers[provider].encryptedApiKey ||
      "";

    if (rawKey !== undefined) {
      encryptedApiKey = rawKey ? await encryptKey(rawKey) : "";
    }

    const updatedSettings = {
      ...currentSettings,
      providers: {
        ...currentSettings.providers,
        [provider]: {
          ...currentSettings.providers[provider],
          ...config,
          encryptedApiKey,
        },
      },
    };

    localStorage.setItem(
      "promptly_engine_settings",
      JSON.stringify(updatedSettings),
    );
    set({ settings: updatedSettings });

    if (currentSettings.currentProvider === provider) {
      set({ availableModels: [], model: "" });
      await get().fetchModels();
    }
  },

  testProviderConnection: async (provider: ProviderType) => {
    const { settings } = get();
    const config = settings.providers[provider];

    if (!config) return { success: false, message: "Configuration not found." };

    const rawKey = config.encryptedApiKey
      ? await decryptKey(config.encryptedApiKey)
      : "";

    if (provider === "gemini" && (!rawKey || rawKey.trim() === "")) {
      return {
        success: false,
        message: "API key is required for Google Gemini.",
      };
    }

    if (
      provider !== "gemini" &&
      (!config.baseUrl || config.baseUrl.trim() === "")
    ) {
      return { success: false, message: "Base URL is required." };
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };

      let url = "";
      if (provider === "gemini") {
        url = "https://generativelanguage.googleapis.com/v1beta/models";
        headers["x-goog-api-key"] = rawKey;
      } else if (provider === "ollama") {
        url = `${config.baseUrl.replace(/\/$/, "")}/api/tags`;
      } else {
        if (rawKey) headers["Authorization"] = `Bearer ${rawKey}`;
        url = `${config.baseUrl.replace(/\/$/, "")}/v1/models`;
      }

      const res = await fetch(url, { method: "GET", headers });

      const contentType = res.headers.get("content-type");
      if (!res.ok) {
        return {
          success: false,
          message: `HTTP ${res.status}: Could not connect to ${provider}.`,
        };
      }

      if (!contentType || !contentType.includes("application/json")) {
        return {
          success: false,
          message:
            "Connection reached, but server returned an invalid format (not JSON).",
        };
      }

      const data = await res.json();
      const hasModels =
        provider === "ollama" ? !!data.models : !!data.data || !!data.models;

      if (!hasModels) {
        return {
          success: false,
          message:
            "Connection successful, but no models found at this endpoint.",
        };
      }

      return { success: true, message: "Handshake verified successfully." };
    } catch (e: any) {
      console.error("Test connection error:", e);
      return {
        success: false,
        message:
          e.message === "Failed to fetch"
            ? "Network error: Verify Ollama is running and CORS is enabled."
            : e.message,
      };
    }
  },
});
