import { MAX_DOCUMENT_BYTES } from "./document-limits.ts";

// CE QUI S'EST RÉELLEMENT PASSÉ, DIT À L'UTILISATEUR (ticket « UPLOAD PDF 17 Mo REFUSÉ »).
//
// Le défaut corrigé : un PDF de 17,2 Mo, sous la limite annoncée de 25 Mo, affichait « Dépôt
// impossible : vérifiez votre connexion. » La connexion n'y était pour rien — nginx renvoyait un
// 413 (sa limite valait 15 Mo), et le client tentait de lire ce corps HTML comme du JSON. Le
// `catch` qui en résultait ne savait plus rien de l'échec, et accusait le réseau.
//
// Deux règles en découlent :
//   1. le statut HTTP est LU avant toute tentative de lecture du corps — un 413 reste un 413 même
//      quand la réponse est une page HTML de proxy ;
//   2. le réseau n'est mis en cause QUE lorsqu'il n'y a eu aucune réponse. Un serveur qui répond
//      n'est jamais un problème de connexion.

export const MAX_DOCUMENT_MB = Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024);

export type UploadFailure =
  /** Le serveur (ou un proxy devant lui) a répondu. `serverMessage` n'existe que si la réponse
   *  était réellement du JSON de l'application — une page d'erreur nginx n'en a pas. */
  | { kind: "http"; status: number; serverMessage?: string | null; filename?: string; fileBytes?: number }
  /** Aucune réponse : requête coupée, réseau perdu, onglet fermé. Le SEUL cas réseau. */
  | { kind: "network" }
  | { kind: "aborted" };

/** Le mégaoctet DÉCIMAL, celui qu'affiche le système d'exploitation de l'utilisateur : son fichier
 *  fait « 17,2 Mo », c'est ce chiffre-là qu'il doit retrouver pendant l'envoi. La limite produit,
 *  elle, reste 25 Mo binaires (26 214 400 octets) — l'écart joue toujours en faveur de
 *  l'utilisateur, jamais contre lui : rien de ce qui est annoncé accepté n'est refusé. */
const ONE_MB = 1_000_000;
const mb = (bytes: number) => (bytes / ONE_MB).toFixed(1).replace(".", ",");

/** Le message affiché. Il nomme la cause réelle, et pour un 413 il donne la taille maximale — c'est
 *  la seule information qui permet à l'utilisateur d'agir. */
export function uploadErrorMessage(failure: UploadFailure): string {
  if (failure.kind === "network") return "L’envoi a été interrompu — réessayez.";
  if (failure.kind === "aborted") return "L’envoi a été interrompu — réessayez.";
  const { status, serverMessage, filename, fileBytes } = failure;
  // 413. Deux situations bien différentes, et il serait faux de les dire pareil :
  //   • le fichier dépasse réellement la limite -> on la rappelle, l'utilisateur peut agir ;
  //   • le fichier est SOUS la limite annoncée et se fait quand même refuser -> ce n'est pas son
  //     fichier qui est en cause, c'est le serveur. C'est exactement le cas du PDF de 17,2 Mo :
  //     lui dire « maximum 25 Mo » l'enverrait compresser un fichier déjà conforme.
  if (status === 413) {
    if (typeof fileBytes === "number" && fileBytes <= MAX_DOCUMENT_BYTES) {
      return `Le serveur a refusé ce fichier de ${mb(fileBytes)} Mo alors que la limite annoncée est de ${MAX_DOCUMENT_MB} Mo : sa configuration est trop restrictive. Signalez-le — le fichier, lui, est valide.`;
    }
    return `Fichier trop volumineux${filename ? ` — « ${filename} »` : ""} : maximum ${MAX_DOCUMENT_MB} Mo.`;
  }
  if (status === 415) return "Format non pris en charge.";
  if (status === 507) return "Espace de stockage indisponible.";
  if (status === 401 || status === 403) return "Session expirée — reconnectez-vous puis réessayez.";
  // Un message de l'application est toujours plus précis qu'un libellé générique : il nomme le
  // document et la règle enfreinte.
  if (typeof serverMessage === "string" && serverMessage.trim().length > 0) return serverMessage;
  if (status === 502 || status === 503 || status === 504) return "Le serveur n’a pas répondu — réessayez dans un instant.";
  return "Le serveur a refusé le fichier.";
}

/** « Envoi du document… 8,4 / 17,2 Mo ». Quand le total n'est pas mesurable, on ne fabrique AUCUN
 *  pourcentage : on dit seulement ce qui est parti. */
export function formatUploadProgress(loaded: number, total: number | null, filename?: string): string {
  const subject = filename ? `Envoi de « ${filename} »` : "Envoi du document";
  if (total === null || !(total > 0)) return `${subject}… ${mb(loaded)} Mo envoyés`;
  return `${subject}… ${mb(loaded)} / ${mb(total)} Mo`;
}

/** Pourcentage RÉEL, ou `null` quand les octets ne sont pas mesurables — jamais un faux. */
export function uploadPercent(loaded: number, total: number | null): number | null {
  if (total === null || !(total > 0)) return null;
  return Math.max(0, Math.min(100, (loaded / total) * 100));
}
