import { requireUser } from "@/lib/auth/session";
import { datStore } from "@/lib/dat/dat-store";
import { createDatDownloadHandler } from "@/lib/dat/dat-handler";

export const GET = createDatDownloadHandler({
  requireUser,
  readDat: (params) => datStore.read(params),
});
