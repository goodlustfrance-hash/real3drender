import { accountModeOrDefault, ACCOUNT_MODE_CHOICES } from "./account-mode.ts";
import type { ProfileUpdate } from "./user-store.ts";

export type RegistrationProfile = Required<Pick<ProfileUpdate, "firstName" | "lastName" | "company" | "phone" | "displayName" | "accountMode">>;
export function registrationProfile(form: FormData): RegistrationProfile | null {
  const read = (name: string) => String(form.get(name) ?? "").trim();
  const firstName = read("firstName"), lastName = read("lastName"), company = read("company"), phone = read("phone");
  if (!firstName || !lastName || [firstName, lastName, company].some(value => value.length > 120 || /[\u0000-\u001f]/.test(value))) return null;
  if (phone.length > 40 || (phone && !/^[+\d\s()./-]{5,40}$/.test(phone))) return null;
  return { firstName, lastName, company, phone, displayName: `${firstName} ${lastName}`, accountMode: accountModeOrDefault(read("accountMode")) };
}
export function registrationAccountLabel(mode: unknown): string {
  return ACCOUNT_MODE_CHOICES.find(choice => choice.id === accountModeOrDefault(mode))!.label;
}
