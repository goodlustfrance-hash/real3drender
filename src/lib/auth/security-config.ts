import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { seal, unseal } from "./sealed-value.ts";

export interface AuthSecurityConfig {
  googleEnabled: boolean; googleClientId: string; googleClientSecret: string;
  turnstileEnabled: boolean; turnstileSiteKey: string; turnstileSecretKey: string;
}
const empty: AuthSecurityConfig = { googleEnabled: false, googleClientId: "", googleClientSecret: "", turnstileEnabled: false, turnstileSiteKey: "", turnstileSecretKey: "" };
const purpose = "auth-security-settings-v1";
export function createAuthSecurityStore(path: string, secret: () => string) {
  return {
    read(): AuthSecurityConfig {
      let content: string;
      try { content = readFileSync(path, "utf8"); } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...empty };
        throw new Error("AUTH_CONFIG_UNREADABLE");
      }
      const config = unseal<AuthSecurityConfig>(content, secret(), purpose);
      if (!config) throw new Error("AUTH_CONFIG_UNREADABLE");
      return { ...empty, ...config };
    },
    save(config: AuthSecurityConfig) {
      if (config.googleEnabled && (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(config.googleClientId) || !config.googleClientSecret)) throw new Error("GOOGLE_CONFIG_INVALID");
      if (config.turnstileEnabled && (!config.turnstileSiteKey || !config.turnstileSecretKey)) throw new Error("TURNSTILE_CONFIG_INVALID");
      if (Object.values(config).some(value => typeof value === "string" && (value.length > 4096 || /[\r\n]/.test(value)))) throw new Error("AUTH_CONFIG_INVALID");
      const encrypted = seal(config, secret(), purpose);
      mkdirSync(dirname(path), { recursive: true });
      const temp = `${path}.${randomUUID()}.tmp`;
      writeFileSync(temp, encrypted, { mode: 0o600, flag: "wx" });
      renameSync(temp, path);
    },
  };
}
export const authSecurityStore = createAuthSecurityStore(
  process.env.AUTH_SECURITY_CONFIG_PATH || join(process.env.APP_DATA_DIR || join(process.cwd(), "data"), "auth-security.enc"),
  () => process.env.AUTH_SESSION_SECRET || "",
);
export function publicAuthSecurity() {
  const config = authSecurityStore.read();
  return { googleEnabled: config.googleEnabled, turnstileSiteKey: config.turnstileEnabled ? config.turnstileSiteKey : "" };
}
