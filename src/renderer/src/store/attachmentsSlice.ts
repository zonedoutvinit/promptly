//src/renderer/src/store/attachmentsSlice.ts
import {
  getImageDimensions,
  toAttachmentMeta,
} from "@renderer/utils/chatHelpers";
import type {
  AppSlice,
  ChatState,
  ImageAttachment,
  SessionImageAttachmentMeta,
} from "../types";
import {
  deleteImageAttachmentFromDB,
  getImageAttachmentsBySession,
  saveImageAttachment,
} from "@renderer/utils/db";

export type AttachmentsSlice = Pick<
  ChatState,
  | "pendingAttachments"
  | "sessionAttachments"
  | "attachImagesToDraft"
  | "removePendingImageAttachment"
  | "clearPendingAttachments"
  | "loadSessionAttachments"
  | "revokeSessionAttachmentUrls"
>;

export const createAttachmentsSlice: AppSlice<AttachmentsSlice> = (
  set,
  get,
) => ({
  pendingAttachments: [],
  sessionAttachments: {},

  attachImagesToDraft: async (files: File[]) => {
    if (!files || files.length === 0) return [];

    const { currentSessionId, pendingAttachments, sessionAttachments } = get();
    const targetSessionId = currentSessionId || "draft";

    const createdMetas: SessionImageAttachmentMeta[] = [];
    const nextSessionMap = { ...sessionAttachments };

    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;

      const id = crypto.randomUUID();
      const { width, height } = await getImageDimensions(file);
      const record: ImageAttachment = {
        id,
        sessionId: targetSessionId,
        name: file.name || `image-${id.slice(0, 8)}`,
        mimeType: file.type,
        size: file.size,
        width,
        height,
        blob: file, // raw Blob stored natively in IndexedDB
        createdAt: Date.now(),
      };

      await saveImageAttachment(record);

      const previewUrl = URL.createObjectURL(file);
      const meta = toAttachmentMeta(record, previewUrl);
      createdMetas.push(meta);
      nextSessionMap[id] = meta;
    }

    if (createdMetas.length > 0) {
      set({
        pendingAttachments: [...pendingAttachments, ...createdMetas],
        sessionAttachments: nextSessionMap,
      });
    }

    return createdMetas;
  },

  removePendingImageAttachment: async (attachmentId: string) => {
    const { pendingAttachments, sessionAttachments, sessions } = get();
    const target = pendingAttachments.find((a) => a.id === attachmentId);
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
    }

    const nextPending = pendingAttachments.filter((a) => a.id !== attachmentId);
    const nextSessionMap = { ...sessionAttachments };
    delete nextSessionMap[attachmentId];

    set({
      pendingAttachments: nextPending,
      sessionAttachments: nextSessionMap,
    });

    // Only delete from IDB if no saved session/message still references it
    const isReferenced = sessions.some(
      (s) =>
        s.attachmentIds?.includes(attachmentId) ||
        s.messages.some((m) => m.attachmentIds?.includes(attachmentId)),
    );

    if (!isReferenced) {
      await deleteImageAttachmentFromDB(attachmentId).catch((err) => {
        console.error("Failed to remove orphan draft attachment:", err);
      });
    }
  },

  clearPendingAttachments: async (deleteFromDB = false) => {
    const { pendingAttachments, sessionAttachments, sessions } = get();
    const nextSessionMap = { ...sessionAttachments };

    for (const item of pendingAttachments) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
      delete nextSessionMap[item.id];

      if (deleteFromDB) {
        const isReferenced = sessions.some(
          (s) =>
            s.attachmentIds?.includes(item.id) ||
            s.messages.some((m) => m.attachmentIds?.includes(item.id)),
        );
        if (!isReferenced) {
          await deleteImageAttachmentFromDB(item.id).catch(() => {});
        }
      }
    }

    set({
      pendingAttachments: [],
      sessionAttachments: nextSessionMap,
    });
  },

  loadSessionAttachments: async (sessionId: string) => {
    if (!sessionId) return;

    try {
      const records = await getImageAttachmentsBySession(sessionId);
      const { sessionAttachments } = get();
      const nextMap = { ...sessionAttachments };

      // Revoke prior URLs for this session before recreating to avoid leaks
      for (const [key, existing] of Object.entries(nextMap)) {
        if (existing.sessionId === sessionId) {
          if (existing.previewUrl) URL.revokeObjectURL(existing.previewUrl);
          delete nextMap[key];
        }
      }

      for (const record of records) {
        const previewUrl = URL.createObjectURL(record.blob);
        nextMap[record.id] = toAttachmentMeta(record, previewUrl);
      }

      set({ sessionAttachments: nextMap });
    } catch (err) {
      console.error("Failed to load session attachments:", err);
    }
  },

  revokeSessionAttachmentUrls: (sessionId?: string) => {
    const { sessionAttachments } = get();
    const nextMap = { ...sessionAttachments };
    let changed = false;

    for (const [id, meta] of Object.entries(nextMap)) {
      if (!sessionId || meta.sessionId === sessionId) {
        if (meta.previewUrl) {
          URL.revokeObjectURL(meta.previewUrl);
        }
        delete nextMap[id];
        changed = true;
      }
    }

    if (changed) {
      set({ sessionAttachments: nextMap });
    }
  },
});
