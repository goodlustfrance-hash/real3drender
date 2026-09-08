// Adapter DWG, désormais assemblé sur l'architecture CAD indépendante (ticket « IMPORT CAD
// INDÉPENDANT »). Il ne sait plus RIEN d'Autodesk : le registre (cad-registry.ts) choisit le moteur
// réellement disponible — LibreDWG en local d'abord, ODA ensuite, Autodesk seulement si un moteur
// externe a été explicitement configuré — et ce fichier n'en voit jamais le nom.
import { createCadArchitectureAdapter } from "./cad-architecture-adapter.ts";

export const dwgImportAdapter = createCadArchitectureAdapter("dwg", ["dwg"]);
