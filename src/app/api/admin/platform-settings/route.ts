import { platformSettingsDeps, platformSettingsListHandler } from "@/lib/admin/platform-settings-deps";
import { createPlatformSettingsSetHandler } from "@/lib/admin/platform-settings-handler";

export const GET = platformSettingsListHandler;
export const PUT = createPlatformSettingsSetHandler(platformSettingsDeps);
