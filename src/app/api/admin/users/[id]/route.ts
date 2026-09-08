import { requireAdmin, requireSuperAdmin } from "@/lib/auth/session";
import { setUserRole, setUserSuspended } from "@/lib/auth/users";
import { createDeleteAdminUserHandler, createUpdateAdminUserHandler } from "@/lib/admin/admin-users-handler";
import { deleteAccount } from "@/lib/account/account-deletion";
import { accountDeletionDeps } from "@/lib/account/account-deletion-deps";

export const PATCH = createUpdateAdminUserHandler({ requireAdmin, requireSuperAdmin, setSuspended: setUserSuspended, setRole: setUserRole });

export const DELETE = createDeleteAdminUserHandler({ requireAdmin, requireSuperAdmin, deleteAccount: (userId) => deleteAccount(userId, accountDeletionDeps()) });
