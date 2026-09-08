import { requireAdmin } from "@/lib/auth/session";
import { listUsersForAdmin } from "@/lib/auth/users";
import { createListAdminUsersHandler } from "@/lib/admin/admin-users-handler";

export const GET = createListAdminUsersHandler({ requireAdmin, listUsers: listUsersForAdmin });
