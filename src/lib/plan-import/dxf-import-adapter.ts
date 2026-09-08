// Adapter DXF, désormais assemblé sur l'architecture CAD indépendante (ticket « IMPORT CAD
// INDÉPENDANT ») : la lecture réelle vit dans src/lib/cad/adapters/dxf-native.ts (parseur
// `dxf-parser`, MIT, 100 % local), le document canonique produit passe par canonical-to-plan.ts.
//
// Ce fichier ne garde que le NOM historique du contrat, pour que la route d'import et ses tests
// existants n'aient pas à changer — et pour prouver que le DXF déjà en production passe bien par la
// nouvelle architecture, sans seconde implémentation en parallèle.
import { createCadArchitectureAdapter } from "./cad-architecture-adapter.ts";

export const dxfImportAdapter = createCadArchitectureAdapter("dxf", ["dxf"]);
