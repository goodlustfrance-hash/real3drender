// Contrat MINIMAL entre les routes de génération et le ledger de crédits (ticket « CRÉDITS +
// ESTIMATION DU COÛT IA »).
//
// Pourquoi une interface plutôt qu'un import direct : les handlers (render, Photo Studio, vidéo)
// sont testables en Node nu et ne doivent dépendre ni du disque, ni des resolveurs de fournisseurs.
// Ils reçoivent donc un « portail » injecté, exactement comme consumeQuota ou rateLimit. La vraie
// implémentation vit dans credit-service.ts et n'est assemblée que dans les route.ts.
//
// La dépendance est FACULTATIVE dans chaque handler : sans portail, la route se comporte
// exactement comme avant ce ticket (aucune réservation, aucun débit). C'est ce qui permet de
// brancher les crédits capacité par capacité, sans jamais laisser une route à moitié instrumentée.
import type { CreditCapability } from "./credit-pricing.ts";

export type CreditHold =
  /** Crédits retenus : `reservationId` doit être commité (succès) ou relâché (échec). */
  | { status: "reserved"; reservationId: string; credits: number }
  /** Rien n'est retenu, et c'est normal — la raison est explicite, jamais silencieuse :
   *  "personal-key" (clé de l'utilisateur : aucun crédit Real3DRender consommé),
   *  "no-price"     (aucun tarif configuré : « Coût non disponible », donc aucun débit),
   *  "already-paid" (cette génération a déjà été débitée : un rejeu ne facture jamais deux fois). */
  | { status: "skipped"; reason: "personal-key" | "no-price" | "already-paid"; credits: number }
  /** Solde insuffisant : la génération ne doit pas partir. */
  | { status: "insufficient"; required: number; balance: number }
  /** Le compte est verrouillé par une autre opération de crédits et ne s'est pas libéré à temps
   *  (ticket « CRÉDITS ATOMIQUES »). On REFUSE la génération plutôt que de l'exécuter sans retenue :
   *  passer outre serait exactement la course que le verrou supprime. En pratique la section
   *  critique dure quelques millisecondes ; ce cas signale un incident, pas un usage normal. */
  | { status: "busy" };

export interface CreditGate {
  /** `reference` est la clé STABLE de la génération (le clic), pas un identifiant tiré au hasard à
   *  chaque tentative : c'est elle qui rend un retry technique inoffensif. */
  /** `personalKey` : décision EXPLICITE de l'appelant quand il connaît la clé réellement utilisée
   *  (le Render Studio laisse l'utilisateur choisir « Crédits Real3DRender » ou « Ma clé API »).
   *  OMIS quand la clé est résolue automatiquement par le fournisseur (Photo Studio, vidéo) : le
   *  portail détermine alors lui-même si une clé personnelle existe. Dans les deux cas la décision
   *  est prise côté serveur — jamais sur la foi d'un champ envoyé par le navigateur. */
  reserve(params: { userId: string; capability: CreditCapability; reference: string; personalKey?: boolean; model?: string }): Promise<CreditHold>;
  commit(params: { userId: string; reservationId: string; capability: CreditCapability; provider?: string; model?: string }): Promise<void>;
  release(params: { userId: string; reservationId: string; note?: string }): Promise<void>;
}

export const CREDITS_INSUFFICIENT_CODE = "CREDITS_INSUFFICIENT";
export const CREDITS_BUSY_CODE = "CREDITS_BUSY";

/** 402 « Payment Required » : le compte est en règle, l'appel est valide, il manque des crédits.
 *  Distinct d'un quota dépassé (429), qui est un frein anti-abus temporaire — le ticket demande
 *  explicitement de ne pas confondre les deux. */
export function insufficientCreditsResponse(required: number, balance: number): Response {
  return Response.json({ error: `Crédits insuffisants : cette génération demande ${required} crédits, votre solde est de ${balance}.`, code: CREDITS_INSUFFICIENT_CODE, required, balance }, { status: 402 });
}

/** 503 : rien n'est cassé côté compte, une autre opération le tient. Réessayer suffit — et surtout,
 *  aucune génération n'est partie sans retenue. */
export function creditsBusyResponse(): Response {
  return Response.json({ error: "Une autre opération est en cours sur votre compte. Réessayez dans un instant.", code: CREDITS_BUSY_CODE }, { status: 503 });
}
