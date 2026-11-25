import english from "./en.json" with { type: "json" };

export type Locale = "fr" | "en";
export const LOCALE_COOKIE = "real3d-language";
export function resolveLocale(value: string | undefined | null): Locale {
  return value === "en" ? "en" : "fr";
}

const dictionary: Readonly<Record<string, string>> = english;
export function createTranslator(locale: Locale) {
  function translate<T extends string | number | boolean | null | undefined>(value: T, ...parameters: Array<string | number | null | undefined>): T {
    if (typeof value !== "string") return value;
    const key = value.trim().replace(/\s+/g, " ");
    const translated = locale === "en" ? dictionary[key] : undefined;
    let text = translated === undefined ? value : value.replace(value.trim(), () => translated);
    if (locale === "en" && translated === undefined) {
      // Storage amounts are formatted by the existing shared server helpers.
      text = text.replace(/^(\d+(?:[.,]\d+)?)\s*(Ko|Mo|Go|To)$/, (_, amount: string, unit: string) => `${amount.replace(",", ".")} ${{ Ko: "kB", Mo: "MB", Go: "GB", To: "TB" }[unit]}`);
    }
    return text.replace(/\{(\d+)\}/g, (token, index: string) => Number(index) >= parameters.length ? token : String(parameters[Number(index)] ?? "")) as T;
  }
  return Object.assign(translate, { locale, formatLocale: locale === "en" ? "en-GB" : "fr-FR" });
}
