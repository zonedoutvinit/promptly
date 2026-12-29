//src/renderer/src/store/uiSlice.ts
import type {
  ChatState,
  SystemProfile,
  SearchStatus,
  AppSlice,
} from "../types";
import {
  DEFAULT_PERSONAS,
  getInitialPersonas,
  getInitialTheme,
} from "./defaults";

export type UiSlice = Pick<
  ChatState,
  | "theme"
  | "customPersonas"
  | "search"
  | "setTheme"
  | "addPersona"
  | "updatePersona"
  | "deletePersona"
  | "setSearchEnabled"
  | "setSearchMaxResults"
>;

export const createUiSlice: AppSlice<UiSlice> = (set, get) => ({
  theme: getInitialTheme(),
  customPersonas: getInitialPersonas(),
  search: {
    enabled: false,
    maxResults: 3,
    status: "idle" as SearchStatus,
  },

  setTheme: (theme: string) => {
    localStorage.setItem("promptly-theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
    set({ theme });
  },

  setSearchEnabled: (enabled) =>
    set((state) => ({ search: { ...state.search, enabled } })),

  setSearchMaxResults: (maxResults) =>
    set((state) => ({ search: { ...state.search, maxResults } })),

  addPersona: (persona) => {
    const newPersona: SystemProfile = {
      ...persona,
      id: `custom-${crypto.randomUUID()}`,
    };
    const updated = [...get().customPersonas, newPersona];
    localStorage.setItem("promptly_custom_personas", JSON.stringify(updated));
    set({ customPersonas: updated });
  },

  updatePersona: (id, updatedFields) => {
    const updated = get().customPersonas.map((p) =>
      p.id === id ? { ...p, ...updatedFields } : p,
    );
    localStorage.setItem("promptly_custom_personas", JSON.stringify(updated));
    set({ customPersonas: updated });
  },

  deletePersona: (id) => {
    const updated = get().customPersonas.filter((p) => p.id !== id);
    localStorage.setItem("promptly_custom_personas", JSON.stringify(updated));
    set({ customPersonas: updated });
  },
});
