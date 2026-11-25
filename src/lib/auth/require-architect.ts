import { requireUser } from "./session";
import { getProfile } from "./users";
import { createRequireArchitect } from "./profession-access";

export const requireArchitect = createRequireArchitect(requireUser, getProfile);
