// LES LIMITES DE DÉPÔT, SANS AUCUNE DÉPENDANCE.
//
// Elles vivaient dans project-document-store.ts, qui importe `node:fs/promises` : les lire depuis
// le navigateur y aurait entraîné tout le module de stockage — et cassé le bundle client. Un
// nombre partagé entre l'interface, l'API et le magasin doit être déclaré à un endroit que les
// trois peuvent lire.
//
// 25 Mo BINAIRES (26 214 400 octets). C'est la limite annoncée dans l'interface, celle que l'API
// applique, et celle que le proxy doit laisser passer — avec une marge, car le corps
// multipart/form-data pèse un peu plus que le fichier (frontières, en-têtes de partie).

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_DOCUMENTS_PER_PROJECT = 40;
/** Ce que le proxy doit accepter au minimum : le fichier, plus l'enveloppe multipart et une marge
 *  raisonnable. C'est la valeur à porter dans `client_max_body_size` du vhost real3drender.com. */
export const MIN_PROXY_BODY_BYTES = 30 * 1024 * 1024;
