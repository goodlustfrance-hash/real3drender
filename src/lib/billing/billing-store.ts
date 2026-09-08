// Stockage de la facturation (ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS », points 2, 5, 7 et 8) :
// la grille de packs administrable, et le journal des transactions.
//
// CE STORE NE TIENT AUCUN SOLDE. Le ticket l'interdit explicitement — « Ne crée pas un deuxième
// système de solde » — et c'est aussi la bonne façon de faire : le solde reste celui du ledger
// (credit-store.ts), et une transaction n'est ici qu'une trace de paiement. C'est purchase-service.ts
// qui fait le lien, en passant par les primitives atomiques existantes.
//
// L'IDENTITÉ d'une transaction est l'identifiant de session Stripe (`cs_...`) : stable, unique par
// paiement, connu du serveur avant tout encaissement, et présent dans chaque événement du webhook.
// C'est lui qui rend l'ajout de crédits idempotent, quel que soit le nombre de fois où Stripe
// rejoue l'événement.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withAccountLock, type AccountLockOptions } from "../credits/account-lock.ts";
import { sortPacks, type CreditPack, type PackCurrency } from "./credit-packs.ts";

/** Cycle de vie d'une transaction. Volontairement court, et sans état « peut-être » :
 *   pending   — session de paiement créée, RIEN n'a été crédité ;
 *   paid      — paiement confirmé par le webhook ET crédits inscrits au ledger ;
 *   cancelled — l'utilisateur a abandonné ou la session a expiré : 0 crédit, définitivement ;
 *   failed    — le paiement a échoué chez le fournisseur : 0 crédit. */
export type PurchaseStatus = "pending" | "paid" | "cancelled" | "failed";

export interface Purchase {
  /** Identifiant de session Stripe — l'identité métier de la transaction. */
  id: string;
  userId: string;
  packId: string;
  /** Copie FIGÉE du pack au moment de l'achat : un pack renommé ou reprisé plus tard ne réécrit
   *  jamais l'historique de quelqu'un qui a déjà payé. */
  packName: string;
  credits: number;
  amountCents: number;
  currency: PackCurrency;
  status: PurchaseStatus;
  createdAt: string;
  updatedAt: string;
  /** Date d'inscription des crédits au ledger. Sa présence EST la preuve que l'achat a été honoré. */
  creditedAt?: string;
  /** Identifiant de l'événement Stripe qui a déclenché l'attribution — pour l'audit. */
  eventId?: string;
  /** Référence de paiement montrée à l'utilisateur et à l'administrateur. */
  paymentReference?: string;
  /** Mode du fournisseur au moment de l'achat : une transaction de test ne doit jamais être
   *  confondue avec une vraie. */
  mode: "test" | "live";
  failureReason?: string;
}

export interface BillingStore {
  listPacks(): Promise<CreditPack[]>;
  listActivePacks(): Promise<CreditPack[]>;
  getPack(packId: string): Promise<CreditPack | null>;
  savePack(pack: Omit<CreditPack, "createdAt" | "updatedAt"> & { id?: string }): Promise<CreditPack>;
  deletePack(packId: string): Promise<void>;

  createPurchase(purchase: Omit<Purchase, "createdAt" | "updatedAt">): Promise<Purchase>;
  getPurchase(purchaseId: string): Promise<Purchase | null>;
  listPurchases(userId?: string): Promise<Purchase[]>;
  /** Mutation SOUS VERROU d'une transaction : c'est la primitive qui rend le webhook idempotent.
   *  `apply` reçoit l'état réel et décide ; son résultat est renvoyé à l'appelant. Elle est
   *  ASYNCHRONE à dessein : l'inscription des crédits au ledger doit se faire À L'INTÉRIEUR de ce
   *  verrou, sinon deux livraisons simultanées du même événement pourraient créditer deux fois
   *  avant que la première n'ait eu le temps d'écrire son état. */
  mutatePurchase<T>(purchaseId: string, apply: (purchase: Purchase) => Promise<{ purchase: Purchase; result: T }>): Promise<T | null>;
}

interface PacksDocument { version: 1; packs: CreditPack[] }

export function createFileBillingStore(dataDir: string, lockOptions: AccountLockOptions = {}): BillingStore {
  const packsFile = join(dataDir, "packs.json");
  const purchasesDir = join(dataDir, "purchases");
  const purchasePath = (id: string) => join(purchasesDir, `${id}.json`);
  const purchaseLock = (id: string) => join(purchasesDir, `${id}.lock`);
  const packsLock = join(dataDir, "packs.lock");

  /** Un identifiant de session Stripe, ou une valeur de test de même forme. Aucune séparation de
   *  chemin n'est possible : le nom de fichier ne peut pas sortir du répertoire. */
  const isPurchaseId = (value: string) => /^[A-Za-z0-9_-]{1,120}$/.test(value);

  /** Les répertoires existent AVANT toute prise de verrou : `withAccountLock` crée le verrou par
   *  `mkdir`, qui échoue si son parent n'existe pas encore. Une seule fois par instance. */
  let prepared: Promise<void> | null = null;
  function ready(): Promise<void> {
    prepared ??= (async () => { await mkdir(purchasesDir, { recursive: true }); })();
    return prepared;
  }

  async function writeAtomic(target: string, data: string): Promise<void> {
    await mkdir(join(target, ".."), { recursive: true });
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, target);
  }

  async function readPacks(): Promise<CreditPack[]> {
    try {
      const document = JSON.parse(await readFile(packsFile, "utf8")) as PacksDocument;
      return Array.isArray(document.packs) ? document.packs : [];
    } catch {
      // Aucun pack configuré : la grille part VIDE, et la page d'achat le dit franchement plutôt
      // que d'afficher des prix d'illustration (voir credit-packs.ts).
      return [];
    }
  }

  async function readPurchase(id: string): Promise<Purchase | null> {
    if (!isPurchaseId(id)) return null;
    try { return JSON.parse(await readFile(purchasePath(id), "utf8")) as Purchase; }
    catch { return null; }
  }

  return {
    async listPacks() { return sortPacks(await readPacks()); },
    async listActivePacks() { return sortPacks((await readPacks()).filter((pack) => pack.active)); },
    async getPack(packId) { return (await readPacks()).find((pack) => pack.id === packId) ?? null; },

    async savePack(input) {
      await ready();
      return withAccountLock(packsLock, async () => {
        const packs = await readPacks();
        const now = new Date().toISOString();
        const existing = input.id ? packs.find((pack) => pack.id === input.id) : undefined;
        const pack: CreditPack = {
          ...input,
          // Un identifiant n'est JAMAIS réutilisé ni recalculé depuis le nom : une transaction
          // passée doit continuer de désigner le pack qu'elle a réellement acheté.
          id: existing?.id ?? input.id ?? `pack_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        const next = existing ? packs.map((entry) => (entry.id === pack.id ? pack : entry)) : [...packs, pack];
        await writeAtomic(packsFile, JSON.stringify({ version: 1, packs: next } satisfies PacksDocument));
        return pack;
      }, lockOptions);
    },

    async deletePack(packId) {
      await ready();
      await withAccountLock(packsLock, async () => {
        const packs = await readPacks();
        await writeAtomic(packsFile, JSON.stringify({ version: 1, packs: packs.filter((pack) => pack.id !== packId) } satisfies PacksDocument));
      }, lockOptions);
    },

    async createPurchase(purchase) {
      await ready();
      const now = new Date().toISOString();
      const record: Purchase = { ...purchase, createdAt: now, updatedAt: now };
      await writeAtomic(purchasePath(record.id), JSON.stringify(record));
      return record;
    },

    async getPurchase(purchaseId) { return readPurchase(purchaseId); },

    async listPurchases(userId) {
      let files: string[];
      try { files = await readdir(purchasesDir); } catch { return []; }
      const purchases: Purchase[] = [];
      for (const file of files) {
        if (!file.endsWith(".json") || file.includes(".tmp")) continue;
        const purchase = await readPurchase(file.slice(0, -5));
        if (purchase && (!userId || purchase.userId === userId)) purchases.push(purchase);
      }
      return purchases.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async mutatePurchase(purchaseId, apply) {
      if (!isPurchaseId(purchaseId)) return null;
      await ready();
      return withAccountLock(purchaseLock(purchaseId), async () => {
        const current = await readPurchase(purchaseId);
        if (!current) return null;
        const { purchase, result } = await apply(current);
        await writeAtomic(purchasePath(purchaseId), JSON.stringify({ ...purchase, updatedAt: new Date().toISOString() }));
        return result;
      }, lockOptions);
    },
  };
}

function resolveBillingDataDir(): string {
  return process.env.BILLING_DATA_DIR || join(process.cwd(), "data", "billing");
}
export const billingStore: BillingStore = createFileBillingStore(resolveBillingDataDir());
