import { requireArchitect as requireUser } from "@/lib/auth/require-architect";
import { cabinetStore } from "@/lib/cabinet/cabinet-store";
import { createCabinetReadHandler, createCabinetSaveHandler } from "@/lib/cabinet/cabinet-handler";

const deps = { requireUser, get: (userId: string) => cabinetStore.get(userId), save: (userId: string, identity: Parameters<typeof cabinetStore.save>[1]) => cabinetStore.save(userId, identity) };

export const GET = createCabinetReadHandler(deps);
export const PUT = createCabinetSaveHandler(deps);
