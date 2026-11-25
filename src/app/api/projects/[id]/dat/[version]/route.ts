import { requireArchitect as requireUser } from "@/lib/auth/require-architect";
import { datStore } from "@/lib/dat/dat-store";
import { createDatDownloadHandler } from "@/lib/dat/dat-handler";

export const GET = createDatDownloadHandler({
  requireUser,
  readDat: (params) => datStore.read(params),
});
