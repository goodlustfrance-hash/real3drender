import { requireAdmin } from "@/lib/auth/session";
import { mediaLibraryStore } from "@/lib/media/media-library-store";
import { createDeleteMediaHandler, createReplaceMediaHandler, createUpdateMediaHandler } from "@/lib/media/media-library-handler";

export const POST = createReplaceMediaHandler({ requireAdmin, store: mediaLibraryStore });
export const PATCH = createUpdateMediaHandler({ requireAdmin, store: mediaLibraryStore });
export const DELETE = createDeleteMediaHandler({ requireAdmin, store: mediaLibraryStore });
