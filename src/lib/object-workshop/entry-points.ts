export const WORKSHOP_ENTRY_POINTS = {
  motifs: 'Importez votre visuel dans « Motifs vectoriels & logos ». Vous pourrez ensuite le répéter comme motif ou le poser sur la 3D comme logo.',
  couleurs: 'La planche de couleurs est ouverte à côté de la 3D. Choisissez un élément pour modifier sa teinte ou sa texture et voir le résultat immédiatement.',
  mockup: 'Le fond transparent est activé. Personnalisez votre meuble et son cadrage, puis choisissez « Télécharger le PNG transparent » dans « Mon résultat ».',
  formes: 'Dessinez votre objet à main levée ou ajustez les points d’une courbe. Choisissez un contour avec épaisseur ou un profil tourné (lampe, vase, pied), réglez les mesures puis générez la forme en 3D. Ajoutez plusieurs éléments pour assembler un meuble.',
  pdf: 'Avant l’export, personnalisez votre meuble et vérifiez ses cotes. « Dossier PDF vectoriel · plans & couleurs » téléchargera les vues et les couleurs de votre création actuelle.',
} as const;

export type WorkshopEntry = keyof typeof WORKSHOP_ENTRY_POINTS;

export function readWorkshopEntry(value: unknown): WorkshopEntry | undefined {
  return typeof value === 'string' && Object.hasOwn(WORKSHOP_ENTRY_POINTS, value)
    ? value as WorkshopEntry : undefined;
}
