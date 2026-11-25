"use client";
import { usePathname } from "next/navigation";
import { LanguageSwitcher } from "./LanguageSwitcher";
const AUTH_PATHS = new Set(["/connexion", "/inscription", "/mot-de-passe-oublie", "/reinitialiser-mot-de-passe", "/verification-requise", "/verifier-email"]);
export function AuthLanguage() {
  const pathname = usePathname();
  return AUTH_PATHS.has(pathname) ? <div className="auth-language"><LanguageSwitcher /></div> : null;
}
