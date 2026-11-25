import { requireArchitect as requireUser } from "@/lib/auth/require-architect";
import { cabinetStore } from "@/lib/cabinet/cabinet-store";
import { createCabinetLogoDeleteHandler, createCabinetLogoReadHandler, createCabinetLogoUploadHandler } from "@/lib/cabinet/cabinet-handler";

export const GET = createCabinetLogoReadHandler({ requireUser, getLogo: (userId) => cabinetStore.getLogo(userId) });
export const POST = createCabinetLogoUploadHandler({ requireUser, putLogo: (userId, params) => cabinetStore.putLogo(userId, params) });
export const DELETE = createCabinetLogoDeleteHandler({ requireUser, deleteLogo: (userId) => cabinetStore.deleteLogo(userId) });
