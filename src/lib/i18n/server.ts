import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { createTranslator, LOCALE_COOKIE, resolveLocale } from "./translate";

export const getLocale = cache(async () => resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value));
export async function getTranslations() { return createTranslator(await getLocale()); }
