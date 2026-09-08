// Formatage d'un poids de fichier — fonction PURE, extraite d'account-usage.ts (qui, lui, lit le
// disque via node:fs). Cette séparation n'est pas cosmétique : la médiathèque affiche le poids de
// chaque média depuis un composant client, et importer account-usage.ts y aurait entraîné
// node:fs/promises dans le bundle navigateur — ce que le build refuse, à juste titre.
//
// account-usage.ts ré-exporte `formatBytes` : tous les appels existants restent inchangés.
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  const units = ["Ko", "Mo", "Go", "To"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) { value /= 1024; unitIndex += 1; }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}
