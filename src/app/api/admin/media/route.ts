import { requireAdmin } from "@/lib/auth/session";
import { mediaLibraryStore } from "@/lib/media/media-library-store";
import { createListMediaHandler, createUploadMediaHandler } from "@/lib/media/media-library-handler";

export const GET = createListMediaHandler({ requireAdmin, store: mediaLibraryStore });
export const POST = createUploadMediaHandler({ requireAdmin, store: mediaLibraryStore });
