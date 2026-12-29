// src/store.ts
import { create } from "zustand";
import { createAttachmentsSlice } from "./store/attachmentsSlice";
import { createProvidersSlice } from "./store/providersSlice";
import { createSessionsSlice } from "./store/sessionsSlice";
import { createUiSlice } from "./store/uiSlice";
import { createWorkspaceSlice } from "./store/workspaceSlice";
import { ChatState } from "./types";

export const useChatStore = create<ChatState>()((set, get, store) => ({
  ...createUiSlice(set, get, store),
  ...createProvidersSlice(set, get, store),
  ...createAttachmentsSlice(set, get, store),
  ...createWorkspaceSlice(set, get, store),
  ...createSessionsSlice(set, get, store),
}));
