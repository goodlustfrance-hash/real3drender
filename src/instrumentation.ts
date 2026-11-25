// Point d'entrée officiel Next.js exécuté UNE SEULE FOIS au démarrage du process serveur (voir la
// documentation Next.js "instrumentation.ts") — c'est ici, et nulle part ailleurs, qu'on peut
// détecter honnêtement "ce process vient de démarrer" (étape "FINITION DU WORKFLOW CORE", point 1 :
// persister les VideoJob afin qu'un restart PM2 ne perde pas l'état). Un job encore
// "queued"/"processing" retrouvé sur disque à cet instant ne peut structurellement pas être en
// cours de traitement (aucune Promise en mémoire ne le porte plus, voir video-job-processor.ts) :
// il est marqué en échec avec un message clair plutôt que relancé automatiquement (jamais un second
// appel fournisseur payant déclenché silencieusement par un redémarrage/crash-loop PM2) ou laissé
// bloqué indéfiniment côté client.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
  const { videoJobStore } = await import("./lib/video/video-job-store.ts");
  const { sweepStuckVideoJobsOnStartup } = await import("./lib/video/video-job-processor.ts");
  // Les crédits retenus par un job interrompu reviennent au solde au même moment (ticket
  // « CRÉDITS ») : une génération qui n'a jamais abouti ne doit rien coûter.
  const { creditGate } = await import("./lib/credits/credit-service.ts");
  await sweepStuckVideoJobsOnStartup(videoJobStore, creditGate);
  // Même règle pour la reconstruction d'un bâtiment (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN »,
  // point 5) : un job encore en cours au démarrage a été interrompu, il est marqué en échec avec sa
  // raison — jamais laissé « en cours » pour toujours, jamais relancé tout seul.
  const { rebuildJobStore } = await import("./lib/projects/rebuild-job.ts");
  const { sweepStuckRebuildJobsOnStartup } = await import("./lib/projects/rebuild-job.ts");
  await sweepStuckRebuildJobsOnStartup(rebuildJobStore);
  const { dossierJobStore, recoverDossierJobs } = await import('./lib/projects/dossier-analysis-store.ts');
  await recoverDossierJobs(dossierJobStore, creditGate);
  // Reprise après crash, côté ledger (ticket « CRÉDITS ATOMIQUES ») : une réservation laissée en
  // suspens par un process tué est restituée. Le balayage ci-dessus ne couvre que les jobs vidéo,
  // qui portent leur réservation ; celui-ci couvre TOUS les comptes, rendu et Photo Studio compris.
  const { creditStore } = await import("./lib/credits/credit-store.ts");
  // D'ABORD la réconciliation (ticket « RÉCONCILIATION CRÉDITS ») : une génération qui a réussi
  // avant l'arrêt doit être débitée, pas remboursée. Le balayage d'expiration qui suit ne touche
  // de toute façon jamais une réservation en attente de règlement.
  const settlement = await creditStore.reconcileSettlements().catch(() => null);
  if (settlement && (settlement.settled > 0 || settlement.alreadySettled > 0 || settlement.dropped > 0 || settlement.pending > 0)) {
    console.warn(`[credits] réconciliation au démarrage : ${settlement.settled} régularisé(s), ${settlement.alreadySettled} déjà réglé(s), ${settlement.dropped} sans objet, ${settlement.pending} encore en attente.`);
  }
  const released = await creditStore.sweepExpiredReservations().catch(() => 0);
  if (released > 0) console.warn(`[credits] ${released} réservation(s) abandonnée(s) restituée(s) au démarrage.`);

  // Médias administrés (ticket « MÉDIAS PERSISTANTS / MEDIA-ID UNIQUEMENT ») : le stockage
  // persistant (data/media/) fait autorité, `public/` n'en est qu'une matérialisation. Un
  // déploiement rend au dépôt ses fichiers d'origine — donc, sans ce rétablissement, un média
  // remplacé depuis la console réapparaîtrait dans son ancienne version après une mise en ligne.
  // C'est ici, et une seule fois par démarrage, qu'on répare cet écart.
  const { mediaLibraryStore } = await import("./lib/media/media-library-store.ts");
  const media = await mediaLibraryStore.materializeLegacyPaths().catch(() => null);
  if (media && media.restored.length > 0) console.warn(`[media] ${media.restored.length} média(s) administré(s) rétabli(s) après déploiement : ${media.restored.join(", ")}`);
  if (media && media.adopted.length > 0) console.warn(`[media] ${media.adopted.length} média(s) téléversé(s) repris dans le stockage persistant.`);
  }
}
