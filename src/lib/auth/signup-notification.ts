import { userStore, type UserStore } from "./user-store.ts";
import { isBootstrapUsable } from "./bootstrap-account.ts";
import { emailSender, type EmailSender } from "../email/email-sender.ts";
import { registrationAccountLabel, type RegistrationProfile } from "./registration-profile.ts";

export async function notifyClientSignup(email: string, profile: RegistrationProfile, verified: boolean,
  users: UserStore = userStore, sender: EmailSender = emailSender, env: Record<string, string | undefined> = process.env) {
  const recipients = new Set(["contact@real3drender.com"]);
  const admins = (await users.listAll()).filter(user => user.role === "super_admin" && !user.suspended);
  for (const admin of admins) recipients.add(admin.email.trim().toLowerCase());
  if (env.AUTH_USER_EMAIL && await isBootstrapUsable(env, users)) recipients.add(env.AUTH_USER_EMAIL.trim().toLowerCase());
  const signup = {
    firstName: profile.firstName, lastName: profile.lastName, company: profile.company, phone: profile.phone,
    email, accountType: registrationAccountLabel(profile.accountMode), verified,
  };
  const results = await Promise.allSettled([...recipients].map(to => sender.send({ to, template: "client-signup", signup })));
  const failed = results.filter(result => result.status === "rejected" || !result.value.ok).length;
  if (failed) console.warn(`[signup-notification] ${failed} notification(s) non envoyée(s). Vérifier la configuration email.`);
  return { attempted: recipients.size, sent: recipients.size - failed, failed };
}
