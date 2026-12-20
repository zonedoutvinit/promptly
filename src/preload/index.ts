//src/preload/index.ts
import { contextBridge, ipcRenderer } from "electron";
import type {
  AudioTranscribePayload,
  ElectronAPI,
  SandboxRunRequest,
  SystemOcrPayload,
} from "../shared/types";

const electronAPI: ElectronAPI = {
  search: (query: string) => ipcRenderer.invoke("perform-search", query),
  encrypt: (text: string) => ipcRenderer.invoke("crypto:encrypt", text),
  decrypt: (cipherText: string) =>
    ipcRenderer.invoke("crypto:decrypt", cipherText),
  ocrSystem: (payload: SystemOcrPayload) =>
    ipcRenderer.invoke("ocr:system", payload),
  transcribeAudio: (payload: AudioTranscribePayload) =>
    ipcRenderer.invoke("audio:transcribe", payload),
  probeSandboxToolchains: () => ipcRenderer.invoke("sandbox:probe"),
  runSandboxCode: (request: SandboxRunRequest) =>
    ipcRenderer.invoke("sandbox:run", request),
  cancelSandboxRun: (runId: string) =>
    ipcRenderer.invoke("sandbox:cancel", runId),
};

contextBridge.exposeInMainWorld("electronAPI", electronAPI);
