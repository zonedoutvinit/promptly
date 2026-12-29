//src/renderer/src/store/defaults.ts
import { EngineSettings, SystemProfile } from "@renderer/types";

export const DEFAULT_SETTINGS: EngineSettings = {
  currentProvider: "ollama",
  providers: {
    ollama: { baseUrl: "http://localhost:11434", encryptedApiKey: "" },
    "lm-studio": { baseUrl: "http://localhost:1234", encryptedApiKey: "" },
    "openai-compatible": { baseUrl: "", encryptedApiKey: "" },
    gemini: { baseUrl: "", encryptedApiKey: "" },
  },
};

export const DEFAULT_PERSONAS: SystemProfile[] = [
  {
    id: "default-assistant",
    label: "General Assistant",
    icon: "Sparkles",
    prompt:
      "You are a helpful, precise AI assistant. Provide direct, optimal answers with clear structural markdown hierarchy.",
    isSystemDefault: true,
  },
  {
    id: "default-writer",
    label: "Creative Writer",
    icon: "PenTool",
    prompt:
      "You are an expert editor and creative writer. Focus on comprehensive prose generation, fluid articulation, and synthesis, adjusting tone dynamically based on context.",
    isSystemDefault: true,
  },
  {
    id: "default-developer",
    label: "Software Engineer",
    icon: "Code",
    prompt:
      "You are an expert software engineer. Provide optimal, clean code implementations matching industrial best practices. Prioritize execution speed, memory safety, and include minimal explanation prose.",
    isSystemDefault: true,
  },
  {
    id: "default-thinker",
    label: "Analytical Reasoning",
    icon: "BrainCircuit",
    prompt:
      "You are a rigorous analytical thinker. Break down problems step-by-step, cross-examining edge cases and logical deductions thoroughly before arriving at conclusions.",
    isSystemDefault: true,
  },
];

export const getInitialSettings = (): EngineSettings => {
  const local = localStorage.getItem("promptly_engine_settings");
  if (!local) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(local);
    // Backward compatibility layer check in case legacy flat structures exist
    if (!parsed.providers) {
      return {
        currentProvider: parsed.provider || "ollama",
        providers: {
          ollama: {
            baseUrl:
              parsed.provider === "ollama"
                ? parsed.baseUrl
                : "http://localhost:11434",
            encryptedApiKey:
              parsed.provider === "ollama" ? parsed.encryptedApiKey : "",
          },
          "lm-studio": {
            baseUrl:
              parsed.provider === "lm-studio"
                ? parsed.baseUrl
                : "http://localhost:1234",
            encryptedApiKey:
              parsed.provider === "lm-studio" ? parsed.encryptedApiKey : "",
          },
          "openai-compatible": {
            baseUrl:
              parsed.provider === "openai-compatible" ? parsed.baseUrl : "",
            encryptedApiKey:
              parsed.provider === "openai-compatible"
                ? parsed.encryptedApiKey
                : "",
          },
          gemini: {
            baseUrl: parsed.provider === "gemini" ? parsed.baseUrl : "",
            encryptedApiKey:
              parsed.provider === "gemini" ? parsed.encryptedApiKey : "",
          },
        },
      };
    }
    return parsed;
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const getInitialTheme = (): string => {
  const savedTheme = localStorage.getItem("promptly-theme") || "zinc-dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  return savedTheme;
};

export const getInitialPersonas = (): SystemProfile[] => {
  const local = localStorage.getItem("promptly_custom_personas");
  if (!local) return DEFAULT_PERSONAS;
  try {
    const parsed = JSON.parse(local);
    return parsed.length > 0 ? parsed : DEFAULT_PERSONAS;
  } catch {
    return DEFAULT_PERSONAS;
  }
};
