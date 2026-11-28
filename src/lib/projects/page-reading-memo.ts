// UNE PAGE N'EST LUE QU'UNE FOIS (ticket « LE CHARGEMENT NE MONTRE RIEN, ET ÉCHOUE »).
//
// La vérification du dossier relit réellement chaque plan — c'est ce qui la rend vraie — puis la
// reconstruction relisait exactement les mêmes pages, avec les mêmes options : l'utilisateur
// attendait deux fois (mesuré : environ 130 secondes par passage sur un dossier de seize pages).
//
// Ce module garde, quelques minutes, le résultat d'une lecture locale d'une page : même contenu
// (empreinte des octets), mêmes options, même résultat. La reconstruction lancée après la
// vérification le retrouve au lieu de le recalculer.
//
// UN REFUS N'EST GARDÉ QUE S'IL EST UN CONSTAT. « Cette page n'a pas d'échelle lisible » est vrai
// tant que la page ne change pas : inutile de la relire pour l'entendre à nouveau. Une panne (un
// rendu interrompu, une mémoire saturée) n'apprend rien sur la page : elle n'est jamais gardée, et
// l'essai suivant relit vraiment. C'est l'appelant qui dit lequel est lequel (`keepRefusal`).
//
// Rien n'est partagé entre deux contenus différents, et chaque appelant reçoit SA copie : il peut
// la modifier sans toucher à ce qu'un autre a lu.
import { createHash } from "node:crypto";

export const PAGE_READING_TTL_MS = 20 * 60 * 1000;
const MAX_ENTRIES = 32;

/** Les mêmes options donnent la même clé, quel que soit l'ordre où l'appelant les a écrites. */
const stableJson = (value: unknown): string => JSON.stringify(value, (_key, inner: unknown) =>
  inner && typeof inner === "object" && !Array.isArray(inner)
    ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : inner);

export interface PageReadingMemo {
  /** Lit avec `read`, ou rend la lecture déjà faite pour ce contenu et ces options. */
  read<T>(kind: string, bytes: ArrayBuffer, options: unknown, read: () => Promise<T>): Promise<T>;
  /** La lecture déjà faite, sans jamais en lancer une : `undefined` si elle manque ou a été refusée. */
  kept<T>(kind: string, bytes: ArrayBuffer, options: unknown): Promise<T | undefined>;
  size(): number;
}

export function createPageReadingMemo(settings: { now?: () => number; ttlMs?: number; maxEntries?: number; keepRefusal?: (error: unknown) => boolean } = {}): PageReadingMemo {
  const now = settings.now ?? (() => Date.now());
  const ttl = settings.ttlMs ?? PAGE_READING_TTL_MS;
  const max = settings.maxEntries ?? MAX_ENTRIES;
  const keepRefusal = settings.keepRefusal ?? (() => false);
  const entries = new Map<string, { at: number; value: Promise<unknown> }>();
  const keyOf = (kind: string, bytes: ArrayBuffer, options: unknown) =>
    `${kind}:${createHash("sha256").update(new Uint8Array(bytes)).digest("hex")}:${stableJson(options)}`;
  const sweep = () => {
    for (const [key, entry] of entries) if (now() - entry.at > ttl) entries.delete(key);
    // Les plus anciennes sortent d'abord : une Map garde l'ordre d'insertion.
    while (entries.size > max) entries.delete(entries.keys().next().value as string);
  };
  return {
    async read<T>(kind: string, bytes: ArrayBuffer, options: unknown, read: () => Promise<T>): Promise<T> {
      sweep();
      const key = keyOf(kind, bytes, options);
      let entry = entries.get(key);
      if (!entry) {
        const created = { at: now(), value: read() };
        created.value.catch((error: unknown) => {
          if (!keepRefusal(error) && entries.get(key) === created) entries.delete(key);
        });
        entries.set(key, created);
        sweep();
        entry = created;
      }
      return structuredClone(await entry.value) as T;
    },
    async kept<T>(kind: string, bytes: ArrayBuffer, options: unknown): Promise<T | undefined> {
      sweep();
      const entry = entries.get(keyOf(kind, bytes, options));
      if (!entry) return undefined;
      try {
        return structuredClone(await entry.value) as T;
      } catch {
        return undefined;
      }
    },
    size: () => entries.size,
  };
}

/** LECTEUR DE PAGE PDF QUI GARDE SES LECTURES LOCALES.
 *
 *  `understand` est la compréhension visuelle PAYANTE : le lecteur ne l'appelle que si la page
 *  s'avère raster à la lecture. La vérification du dossier lit sans elle ; la reconstruction la
 *  propose quand l'utilisateur a permis les appels payants. Les deux lectures sont la même tant que
 *  la page ne la demande pas — et c'est la lecture elle-même qui le dit. */
export function keptPdfPageReader<Understanding, Input extends { bytes: ArrayBuffer; understand?: () => Promise<Understanding | null> }, Reading>(
  memo: PageReadingMemo,
  read: (input: Input) => Promise<Reading>,
): (input: Input) => Promise<Reading> {
  interface Kept { reading: Reading; understandingWanted: boolean }
  const optionsOf = (input: Input) => {
    const options: Partial<Input> = { ...input };
    delete options.bytes;
    delete options.understand;
    return options;
  };
  return async (input) => {
    if (input.understand) {
      // COMPRÉHENSION PAYANTE PERMISE. Une page qui ne l'a pas demandée à sa lecture locale ne la
      // demandera pas davantage : la lecture gardée est exactement celle-ci. Une page qui l'a
      // demandée est relue, avec elle — jamais une lecture locale à la place d'une lecture enrichie.
      const kept = await memo.kept<Kept>("pdf-page", input.bytes, optionsOf(input));
      return kept && !kept.understandingWanted ? kept.reading : read(input);
    }
    const kept = await memo.read<Kept>("pdf-page", input.bytes, optionsOf(input), async () => {
      // SONDE GRATUITE : elle répond « aucune compréhension » — exactement la lecture locale — et
      // NOTE que la page l'a demandée. C'est ce qui dira si cette lecture vaut encore plus tard.
      let understandingWanted = false;
      const reading = await read({ ...input, understand: async () => { understandingWanted = true; return null; } });
      return { reading, understandingWanted };
    });
    return kept.reading;
  };
}

/** LECTEUR DE PLAN IMAGE QUI GARDE SES LECTURES. Une image dont l'échelle est imposée par les
 *  autres niveaux (`estimate`), ou déjà décodée par l'appelant (`loaded`), dépend d'autre chose que
 *  de ses octets : elle n'est jamais gardée. */
export function keptImagePlanReader<Input extends { bytes: ArrayBuffer; estimate?: unknown; loaded?: unknown }, Reading>(
  memo: PageReadingMemo,
  read: (input: Input) => Promise<Reading>,
): (input: Input) => Promise<Reading> {
  return (input) => {
    if (input.estimate || input.loaded) return read(input);
    const options: Partial<Input> = { ...input };
    delete options.bytes;
    return memo.read("image-plan", input.bytes, options, () => read(input));
  };
}
