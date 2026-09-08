// LEDGER de crédits Real3DRender (ticket « CRÉDITS + ESTIMATION DU COÛT IA »).
//
// Le cycle exigé par le ticket, et rien d'autre :
//   estimate → reserve → generate → commit,  et  release/refund en cas d'échec.
//
// Ce que « réserver » veut dire ici : les crédits quittent le solde DISPONIBLE dès la réservation
// et sont tenus à part (`held`). Deux générations lancées coup sur coup ne peuvent donc pas
// dépenser deux fois le même crédit, et un échec restitue exactement ce qui avait été retenu.
//
// IDEMPOTENCE (« Un retry technique ne doit jamais facturer deux fois la même génération ») : chaque
// réservation porte la clé stable du CLIC (voir VideoJob.requestId, ticket « BUG VIDÉO EN
// DOUBLE »). Rejouer la même clé retrouve la réservation existante — ou, si elle a déjà été
// débitée, le dit explicitement — mais ne retient JAMAIS un second montant. C'est ce qui garantit
// que le doublon vidéo, même s'il revenait, ne pourrait pas produire un double débit.
//
// Stockage : un fichier JSON par utilisateur, écriture atomique tmp+rename — même principe que
// quota-store.ts / video-store.ts, aucune base externe.
//
// ATOMICITÉ (ticket « CRÉDITS ATOMIQUES / CONCURRENCE UNIQUEMENT »). L'écriture était déjà atomique,
// mais pas la SÉQUENCE lire → décider → écrire : deux requêtes simultanées lisaient le même solde et
// pouvaient réserver deux fois les mêmes crédits, ou perdre une ligne d'historique. TOUTE mutation
// (attribution, retrait, réservation, débit, restitution, expiration) passe désormais par un verrou
// exclusif par compte (voir account-lock.ts) : file d'attente en mémoire dans le process, verrou
// `mkdir` sur disque entre process. La lecture (`get`) reste sans verrou : grâce au rename atomique,
// un lecteur voit toujours un fichier COMPLET — l'ancien ou le nouveau, jamais un mélange.
//
// RÈGLEMENT DIFFÉRÉ (ticket « RÉCONCILIATION CRÉDITS APRÈS GÉNÉRATION RÉUSSIE »). Une génération peut
// réussir chez le fournisseur alors que le débit, lui, ne peut pas être écrit à cet instant précis
// (compte verrouillé par une autre opération). Rembourser dans ce cas serait faux : le service a
// bien été rendu. On enregistre donc un état PERSISTANT, `pending_settlement`, dans un journal à
// part — `<dataDir>/settlements/<reservationId>.json` — puis on retente le débit, à l'identique et
// autant de fois qu'il le faut.
//
// Pourquoi un fichier SÉPARÉ, et pas un champ sur le compte : au moment où l'on doit noter le
// règlement en attente, le compte est justement inaccessible (c'est la raison même de l'échec).
// Écrire le journal ne prend aucun verrou de compte et reste atomique (tmp + rename).
//
// RÉSERVATIONS ORPHELINES. Un process tué entre la réservation et son débit laisserait des crédits
// retenus pour toujours. Toute réservation plus vieille que RESERVATION_TTL_MS est donc restituée
// automatiquement — au démarrage du serveur (sweepExpiredReservations) et, sans même attendre un
// redémarrage, à la première opération suivante sur le compte. UNE EXCEPTION, et une seule : une
// réservation dont le règlement est en attente n'est JAMAIS traitée comme abandonnée, quel que soit
// son âge — la génération a réussi, elle doit être débitée, pas remboursée. L'échéance est par
// ailleurs volontairement très supérieure à la plus longue génération possible.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CreditCapability } from "./credit-pricing.ts";
import { AccountLockTimeoutError, withAccountLock, type AccountLockOptions } from "./account-lock.ts";

export { AccountLockTimeoutError };

export type CreditEntryKind = "grant" | "debit" | "refund" | "adjustment";

/** Une ligne d'HISTORIQUE, telle qu'elle est lue par l'utilisateur : date, opération,
 *  fonctionnalité, fournisseur/modèle, crédits débités ou restitués. `credits` est TOUJOURS
 *  positif — c'est `kind` qui donne le sens, jamais un signe à interpréter. */
export interface CreditEntry {
  id: string;
  at: string;
  kind: CreditEntryKind;
  credits: number;
  balanceAfter: number;
  capability?: CreditCapability;
  provider?: string;
  model?: string;
  note?: string;
  /** Identifiant du super_admin pour une attribution ou un ajustement — jamais pour un débit. */
  actor?: string;
  /** Clé stable de la génération (idempotence) : c'est ce qui relie une restitution à son débit. */
  reference?: string;
}

export interface CreditReservation {
  id: string;
  capability: CreditCapability;
  credits: number;
  reference: string;
  createdAt: string;
}

/** Règlement EN ATTENTE : tout ce qu'il faut pour rejouer un débit à l'identique, plus tard, sans
 *  jamais relancer la génération. `reservationId` et `reference` (la clé du clic) sont conservés
 *  tels quels : c'est ce qui garantit qu'un rejeu débite la MÊME chose, une seule fois. */
export interface PendingSettlement {
  userId: string;
  reservationId: string;
  reference: string;
  capability: CreditCapability;
  credits: number;
  provider?: string;
  model?: string;
  note?: string;
  markedAt: string;
  attempts: number;
  lastError?: string;
}

/** Ce qu'une tentative de règlement a RÉELLEMENT fait :
 *  - "settled"         : la retenue vient d'être débitée ;
 *  - "already-settled" : un débit portant cette clé existait déjà — rien de plus n'est écrit ;
 *  - "gone"            : ni retenue ni débit (la génération avait été remboursée) — on ne débite
 *                        surtout pas « au cas où » ;
 *  - "busy"            : le compte est toujours verrouillé, on retentera. */
export type SettlementOutcome = "settled" | "already-settled" | "gone" | "busy";

export interface CreditAccount {
  /** Solde DISPONIBLE, réservations déjà déduites. */
  balance: number;
  /** Crédits retenus par des générations en cours. */
  held: number;
  entries: CreditEntry[];
  reservations: CreditReservation[];
}

export type ReserveOutcome =
  | { status: "reserved" | "reused"; reservationId: string; credits: number; balance: number }
  /** Une réservation portant CETTE clé a déjà été débitée : la génération a déjà été payée, le
   *  rejeu ne doit rien débiter de plus. */
  | { status: "already-committed"; credits: number; balance: number }
  | { status: "insufficient"; required: number; balance: number };

export interface CreditStore {
  get(userId: string): Promise<CreditAccount>;
  /** Attribution de crédits. `reference` (ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS ») porte la
   *  référence du paiement et rend l'attribution IDEMPOTENTE : rejouer la même référence ne
   *  crédite pas une seconde fois. Une attribution manuelle de super_admin n'en porte pas — deux
   *  attributions manuelles identiques restent deux gestes distincts et volontaires. */
  grant(userId: string, credits: number, options: { actor: string; note?: string; reference?: string }): Promise<CreditAccount>;
  /** Ajustement signé du Super Admin : positif = ajout, négatif = retrait. Le solde ne descend
   *  jamais sous zéro — le retrait réellement appliqué est celui inscrit dans l'historique. */
  adjust(userId: string, delta: number, options: { actor: string; note?: string }): Promise<CreditAccount>;
  reserve(params: { userId: string; capability: CreditCapability; credits: number; reference: string }): Promise<ReserveOutcome>;
  /** Transforme une retenue en DÉBIT réel. `credits` (le prix du modèle qui a répondu) ne peut pas
   *  dépasser le montant réservé ; la différence est restituée au solde. */
  commit(params: { userId: string; reservationId: string; credits: number; provider?: string; model?: string; note?: string }): Promise<CreditAccount>;
  /** Annule une retenue : les crédits reviennent au solde, et l'historique le dit — un utilisateur
   *  doit pouvoir vérifier qu'une génération échouée ne lui a rien coûté. */
  release(params: { userId: string; reservationId: string; note?: string }): Promise<CreditAccount>;
  /** Tous les comptes portant un solde ou un historique — pour la vue Super Admin. */
  listUserIds(): Promise<string[]>;
  /** Note qu'une génération RÉUSSIE reste à débiter (ticket « RÉCONCILIATION »). N'exige aucun
   *  verrou de compte : c'est précisément quand le compte est inaccessible que cet appel a lieu. */
  recordPendingSettlement(record: Omit<PendingSettlement, "markedAt" | "attempts"> & { lastError?: string }): Promise<void>;
  listPendingSettlements(): Promise<PendingSettlement[]>;
  /** Rejoue UN règlement, sous verrou et de façon idempotente. */
  settlePending(record: PendingSettlement): Promise<SettlementOutcome>;
  /** Rejoue TOUS les règlements en attente : au démarrage du serveur, et à chaque nouvelle
   *  tentative. Un règlement qui échoue encore reste dans le journal ; tous les autres en sortent. */
  reconcileSettlements(): Promise<{ settled: number; alreadySettled: number; dropped: number; pending: number }>;
  /** Restitue les réservations abandonnées (process tué avant le débit ou la restitution). Appelée
   *  au démarrage du serveur — et appliquée de toute façon, compte par compte, à la première
   *  opération suivante : aucune réservation ne reste orpheline en permanence, même sans
   *  redémarrage. Renvoie le nombre de réservations restituées. */
  sweepExpiredReservations(): Promise<number>;
}

/** Historique borné : un compte très actif ne doit pas faire grossir indéfiniment un fichier relu
 *  à chaque opération. Les plus ANCIENNES lignes sortent, jamais les plus récentes. */
export const MAX_CREDIT_ENTRIES = 300;

/** Âge au-delà duquel une réservation est tenue pour ABANDONNÉE et restituée (ticket « CRÉDITS
 *  ATOMIQUES »). Très supérieure à la plus longue génération possible — la vidéo, la seule qui se
 *  compte en minutes, expire côté fournisseur bien avant : aucune génération réelle ne peut voir sa
 *  réservation s'évaporer sous elle. */
export const RESERVATION_TTL_MS = 60 * 60 * 1000;

const EMPTY: CreditAccount = { balance: 0, held: 0, entries: [], reservations: [] };

function safeUserId(userId: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(userId);
}

export function createFileCreditStore(dataDir: string, clock: () => number = Date.now, lockOptions: AccountLockOptions = {}): CreditStore {
  const path = (userId: string) => join(dataDir, `${userId}.json`);
  // Le verrou porte le nom du compte : deux comptes différents ne s'attendent jamais.
  const lockPath = (userId: string) => join(dataDir, `${userId}.lock`);

  async function read(userId: string): Promise<CreditAccount> {
    try {
      const raw = JSON.parse(await readFile(path(userId), "utf8")) as Partial<CreditAccount>;
      const reservations = Array.isArray(raw.reservations) ? raw.reservations : [];
      return {
        balance: typeof raw.balance === "number" && Number.isFinite(raw.balance) ? raw.balance : 0,
        held: reservations.reduce((total, reservation) => total + (reservation?.credits ?? 0), 0),
        entries: Array.isArray(raw.entries) ? raw.entries : [],
        reservations,
      };
    } catch {
      return { ...EMPTY, entries: [], reservations: [] };
    }
  }

  async function write(userId: string, account: CreditAccount): Promise<CreditAccount> {
    await mkdir(dataDir, { recursive: true });
    const target = path(userId);
    const tmp = `${target}.${randomUUID()}.tmp`;
    const stored = { balance: account.balance, entries: account.entries.slice(0, MAX_CREDIT_ENTRIES), reservations: account.reservations };
    await writeFile(tmp, JSON.stringify(stored));
    await rename(tmp, target);
    return { ...stored, held: account.reservations.reduce((total, reservation) => total + reservation.credits, 0) };
  }

  function append(account: CreditAccount, entry: Omit<CreditEntry, "id" | "at" | "balanceAfter">, balance: number, at: string): CreditEntry[] {
    return [{ id: randomUUID(), at, balanceAfter: balance, ...entry }, ...account.entries].slice(0, MAX_CREDIT_ENTRIES);
  }

  /** Restitue, dans l'état LU, toute réservation trop ancienne. Appliquée au début de chaque
   *  mutation : c'est ce qui garantit qu'une réservation orpheline ne survit jamais à la prochaine
   *  opération du compte, sans dépendre d'un redémarrage. */
  function expireOrphans(account: CreditAccount, protectedIds: ReadonlySet<string>): { account: CreditAccount; expired: number } {
    const now = clock();
    // Une réservation dont le règlement est en attente n'est pas abandonnée : sa génération a
    // RÉUSSI et attend seulement d'être débitée. La rembourser serait offrir le service.
    const stale = account.reservations.filter((reservation) => now - Date.parse(reservation.createdAt) > RESERVATION_TTL_MS && !protectedIds.has(reservation.id));
    if (stale.length === 0) return { account, expired: 0 };
    let balance = account.balance;
    let entries = account.entries;
    const at = new Date(now).toISOString();
    for (const reservation of stale) {
      balance += reservation.credits;
      if (reservation.credits > 0) {
        const refund: CreditEntry = { id: randomUUID(), at, balanceAfter: balance, kind: "refund", credits: reservation.credits, capability: reservation.capability, reference: reservation.reference, note: "Réservation abandonnée — crédits restitués" };
        entries = [refund, ...entries].slice(0, MAX_CREDIT_ENTRIES);
      }
    }
    const live = account.reservations.filter((reservation) => !stale.includes(reservation));
    return { account: { balance, entries, reservations: live, held: live.reduce((total, item) => total + item.credits, 0) }, expired: stale.length };
  }

  // Journal des règlements en attente. Un fichier par réservation, nommé par son identifiant (un
  // UUID) : le nom du fichier EST la clé d'idempotence, deux enregistrements de la même génération
  // ne peuvent donc pas coexister.
  const settlementsDir = join(dataDir, "settlements");
  const settlementPath = (reservationId: string) => join(settlementsDir, `${reservationId}.json`);
  const isReservationId = (value: string) => /^[A-Za-z0-9_-]{1,80}$/.test(value);

  async function writeAtomic(target: string, data: string): Promise<void> {
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, target);
  }

  async function readSettlements(): Promise<PendingSettlement[]> {
    let files: string[];
    try { files = await readdir(settlementsDir); } catch { return []; }
    const records: PendingSettlement[] = [];
    for (const file of files) {
      if (!file.endsWith(".json") || file.includes(".tmp")) continue;
      try { records.push(JSON.parse(await readFile(join(settlementsDir, file), "utf8")) as PendingSettlement); }
      catch { /* entrée illisible ignorée : elle ne doit jamais bloquer les autres règlements */ }
    }
    return records;
  }

  /** Identifiants des réservations dont le règlement est en attente — lus au moment où l'expiration
   *  s'apprête à rembourser, et seulement à ce moment-là. */
  async function pendingIds(): Promise<Set<string>> {
    let files: string[];
    try { files = await readdir(settlementsDir); } catch { return new Set(); }
    return new Set(files.filter((file) => file.endsWith(".json") && !file.includes(".tmp")).map((file) => file.slice(0, -5)));
  }

  async function listIds(): Promise<string[]> {
    try {
      return (await readdir(dataDir)).filter((file) => file.endsWith(".json") && !file.includes(".tmp")).map((file) => file.slice(0, -5));
    } catch {
      return [];
    }
  }

  /** LA séquence critique : lire → décider → écrire, entièrement sous verrou. Aucune mutation de ce
   *  fichier ne doit exister en dehors de cette fonction — c'est elle, et elle seule, qui rend deux
   *  requêtes simultanées incapables de dépenser les mêmes crédits. */
  function mutate<T>(userId: string, apply: (account: CreditAccount) => { account: CreditAccount; result?: T }): Promise<{ account: CreditAccount; result?: T }> {
    return withAccountLock(lockPath(userId), async () => {
      await mkdir(dataDir, { recursive: true });
      const current = await read(userId);
      // La liste des règlements en attente n'est lue que s'il y a réellement quelque chose à
      // expirer — c'est-à-dire presque jamais.
      const hasStale = current.reservations.some((reservation) => clock() - Date.parse(reservation.createdAt) > RESERVATION_TTL_MS);
      const { account } = expireOrphans(current, hasStale ? await pendingIds() : new Set());
      const outcome = apply(account);
      const written = await write(userId, outcome.account);
      return { account: written, ...(outcome.result !== undefined ? { result: outcome.result } : {}) };
    }, lockOptions);
  }

  return {
    async get(userId) {
      if (!safeUserId(userId)) return { ...EMPTY, entries: [], reservations: [] };
      return read(userId);
    },

    // Les cinq mutations ci-dessous ont la MÊME forme : tout ce qu'elles décident est décidé à
    // l'intérieur de mutate(), donc sous verrou, sur un état qui ne peut plus changer sous leurs
    // pieds entre la lecture et l'écriture.
    async grant(userId, credits, { actor, note, reference }) {
      const amount = Math.max(0, Math.round(credits));
      const { account } = await mutate(userId, (current) => {
        if (amount === 0) return { account: current };
        // Idempotence par référence de paiement : sous verrou, on relit l'historique et on refuse
        // d'écrire une seconde attribution portant la même référence. C'est la deuxième barrière
        // contre un webhook rejoué — la première étant l'état de la transaction elle-même
        // (billing-store.ts, mutatePurchase), qui, lui, ne peut pas être tronqué par l'historique.
        if (reference && current.entries.some((entry) => entry.kind === "grant" && entry.reference === reference)) return { account: current };
        const balance = current.balance + amount;
        const at = new Date(clock()).toISOString();
        return { account: { ...current, balance, entries: append(current, { kind: "grant", credits: amount, actor, ...(note ? { note } : {}), ...(reference ? { reference } : {}) }, balance, at) } };
      });
      return account;
    },

    async adjust(userId, delta, { actor, note }) {
      const amount = Math.round(delta);
      const { account } = await mutate(userId, (current) => {
        if (amount === 0) return { account: current };
        // Un retrait ne peut pas creuser le solde : on retire ce qui existe, et l'historique inscrit
        // le montant RÉELLEMENT retiré — jamais celui qui avait été demandé.
        const applied = amount < 0 ? -Math.min(current.balance, -amount) : amount;
        if (applied === 0) return { account: current };
        const balance = current.balance + applied;
        const at = new Date(clock()).toISOString();
        return { account: { ...current, balance, entries: append(current, { kind: applied > 0 ? "grant" : "adjustment", credits: Math.abs(applied), actor, ...(note ? { note } : {}) }, balance, at) } };
      });
      return account;
    },

    async reserve({ userId, capability, credits, reference }) {
      const amount = Math.max(0, Math.round(credits));
      const { result } = await mutate<ReserveOutcome>(userId, (current) => {
        // Rejeu de la MÊME clé : jamais une seconde retenue. La recherche et l'écriture sont dans
        // la même section critique — c'est ce qui rend vingt appels simultanés incapables de créer
        // deux réservations.
        const existing = current.reservations.find((reservation) => reservation.reference === reference);
        if (existing) return { account: current, result: { status: "reused", reservationId: existing.id, credits: existing.credits, balance: current.balance } };
        const debited = current.entries.find((entry) => entry.kind === "debit" && entry.reference === reference);
        if (debited) return { account: current, result: { status: "already-committed", credits: debited.credits, balance: current.balance } };
        if (amount > current.balance) return { account: current, result: { status: "insufficient", required: amount, balance: current.balance } };
        const reservation: CreditReservation = { id: randomUUID(), capability, credits: amount, reference, createdAt: new Date(clock()).toISOString() };
        const reservations = [...current.reservations, reservation];
        return {
          account: { ...current, balance: current.balance - amount, reservations, held: reservations.reduce((total, item) => total + item.credits, 0) },
          result: { status: "reserved", reservationId: reservation.id, credits: amount, balance: current.balance - amount },
        };
      });
      // `result` est renseigné par toutes les branches ci-dessus ; ce repli n'existe que pour le
      // typage, et décrit le cas le plus sûr : rien n'a été retenu.
      return result ?? { status: "insufficient", required: amount, balance: 0 };
    },

    async commit({ userId, reservationId, credits, provider, model, note }) {
      const { account } = await mutate(userId, (current) => {
        const reservation = current.reservations.find((item) => item.id === reservationId);
        // Réservation absente : déjà débitée, déjà restituée, ou expirée (voir RESERVATION_TTL_MS).
        // On ne débite RIEN — jamais un débit sans retenue correspondante.
        if (!reservation) return { account: current };
        const charged = Math.min(Math.max(0, Math.round(credits)), reservation.credits);
        // Le reliquat (fourchette réservée au plafond, prix réel plus bas) revient au solde.
        const balance = current.balance + (reservation.credits - charged);
        const at = new Date(clock()).toISOString();
        const entries = append(current, {
          kind: "debit", credits: charged, capability: reservation.capability, reference: reservation.reference,
          ...(provider ? { provider } : {}), ...(model ? { model } : {}), ...(note ? { note } : {}),
        }, balance, at);
        const reservations = current.reservations.filter((item) => item.id !== reservationId);
        return { account: { balance, entries, reservations, held: reservations.reduce((total, item) => total + item.credits, 0) } };
      });
      return account;
    },

    async release({ userId, reservationId, note }) {
      const { account } = await mutate(userId, (current) => {
        const reservation = current.reservations.find((item) => item.id === reservationId);
        // Même règle que commit : une réservation déjà rendue ne peut pas l'être une seconde fois.
        if (!reservation) return { account: current };
        const balance = current.balance + reservation.credits;
        const at = new Date(clock()).toISOString();
        const entries = reservation.credits > 0
          ? append(current, { kind: "refund", credits: reservation.credits, capability: reservation.capability, reference: reservation.reference, note: note ?? "Génération non aboutie — crédits restitués" }, balance, at)
          : current.entries;
        const reservations = current.reservations.filter((item) => item.id !== reservationId);
        return { account: { balance, entries, reservations, held: reservations.reduce((total, item) => total + item.credits, 0) } };
      });
      return account;
    },

    async listUserIds() {
      return listIds();
    },

    async recordPendingSettlement(record) {
      if (!isReservationId(record.reservationId)) return;
      await mkdir(settlementsDir, { recursive: true });
      // Un enregistrement déjà présent est CONSERVÉ dans son essence (montant, clé, date de
      // marquage) : seules les tentatives sont comptées. Rien ne doit pouvoir transformer un
      // règlement en attente en un règlement différent.
      const existing = await readFile(settlementPath(record.reservationId), "utf8").then((raw) => JSON.parse(raw) as PendingSettlement).catch(() => null);
      const next: PendingSettlement = existing
        ? { ...existing, attempts: existing.attempts + 1, ...(record.lastError ? { lastError: record.lastError } : {}) }
        : { ...record, markedAt: new Date(clock()).toISOString(), attempts: 1 };
      await writeAtomic(settlementPath(record.reservationId), JSON.stringify(next));
    },

    async listPendingSettlements() {
      return readSettlements();
    },

    async settlePending(record) {
      if (!isReservationId(record.reservationId)) return "gone";
      try {
        const { result } = await mutate<SettlementOutcome>(record.userId, (current) => {
          const reservation = current.reservations.find((item) => item.id === record.reservationId);
          if (!reservation) {
            // Ni retenue : soit le débit est déjà passé (rejeu), soit la génération a été
            // remboursée. La présence d'un débit portant CETTE clé tranche, et rien d'autre.
            const debited = current.entries.some((entry) => entry.kind === "debit" && entry.reference === record.reference);
            return { account: current, result: debited ? "already-settled" : "gone" };
          }
          const charged = Math.min(Math.max(0, Math.round(record.credits)), reservation.credits);
          const balance = current.balance + (reservation.credits - charged);
          const at = new Date(clock()).toISOString();
          const entries = append(current, {
            kind: "debit", credits: charged, capability: reservation.capability, reference: reservation.reference,
            ...(record.provider ? { provider: record.provider } : {}), ...(record.model ? { model: record.model } : {}),
            note: record.note ?? "Débit régularisé après génération réussie",
          }, balance, at);
          const reservations = current.reservations.filter((item) => item.id !== record.reservationId);
          return { account: { balance, entries, reservations, held: reservations.reduce((total, item) => total + item.credits, 0) }, result: "settled" };
        });
        return result ?? "gone";
      } catch (error) {
        // Toujours verrouillé : on ne perd rien, le journal reste et on retentera.
        if (error instanceof AccountLockTimeoutError) return "busy";
        throw error;
      }
    },

    async reconcileSettlements() {
      const tally = { settled: 0, alreadySettled: 0, dropped: 0, pending: 0 };
      for (const record of await readSettlements()) {
        const outcome = await this.settlePending(record).catch(() => "busy" as SettlementOutcome);
        if (outcome === "busy") {
          tally.pending += 1;
          await this.recordPendingSettlement({ ...record, lastError: "compte encore verrouillé" });
          continue;
        }
        if (outcome === "settled") tally.settled += 1;
        else if (outcome === "already-settled") tally.alreadySettled += 1;
        else tally.dropped += 1;
        // Réglé, déjà réglé ou sans objet : le journal n'a plus rien à en dire.
        await rm(settlementPath(record.reservationId), { force: true }).catch(() => undefined);
      }
      return tally;
    },

    async sweepExpiredReservations() {
      let released = 0;
      for (const userId of await listIds()) {
        // mutate() applique DÉJÀ l'expiration à la lecture : une mutation neutre suffit, et elle est
        // prise sous verrou comme toutes les autres.
        const before = (await read(userId)).reservations.length;
        const { account } = await mutate(userId, (current) => ({ account: current })).catch(() => ({ account: null }));
        if (account) released += Math.max(0, before - account.reservations.length);
      }
      return released;
    },
  };
}

function resolveCreditsDataDir(): string {
  return process.env.CREDITS_DATA_DIR || join(process.cwd(), "data", "credits");
}

export const creditStore: CreditStore = createFileCreditStore(resolveCreditsDataDir());
