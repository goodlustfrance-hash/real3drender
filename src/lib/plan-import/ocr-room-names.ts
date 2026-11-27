// LES NOMS DE PIÈCES LUS PAR OCR, RÉPARÉS.
//
// Sur une image de plan, le nom d'une pièce est lu par reconnaissance de caractères. Un trait de
// mobilier qui traverse le mot, une lettre collée à un mur, et « DISCOTHÈQUE » devient
// « DISCC HEQUE », « CIRCULATION » « ORCULATION », « CUISINE » « t CUISI ». Le nom affiché dans la
// maquette, les surfaces et les documents commerciaux était alors du charabia.
//
// Ce module ne CHOISIT aucun nom et n'en écarte aucun : un mot qu'il ne connaît pas reste tel qu'il
// est lu (« Showroom », « Espace détente », un nom propre). Il ne fait que RÉPARER un mot abîmé
// quand un seul nom d'espace courant en est à une ou deux lettres — ou en est le début coupé — et
// seulement sur un mot assez long pour que la ressemblance ne soit pas un hasard : « PILIER » n'est
// pas un « PALIER » mal lu, « BOUCHE » n'est pas « DOUCHE ».
//
// Il ne s'applique qu'aux textes venus de l'OCR. Un PDF vectoriel ou un DWG porte son texte exact.

/** Les mots qui nomment un espace sur un plan, dans les langues où ils sont dessinés. */
const ROOM_WORDS = [
  "séjour", "salon", "cuisine", "kitchenette", "chambre", "salle", "bains", "douche", "entrée", "dégagement", "couloir",
  "circulation", "bureau", "cellier", "buanderie", "lingerie", "garage", "parking", "terrasse", "balcon", "loggia", "véranda",
  "dressing", "placard", "rangement", "palier", "escalier", "réserve", "stockage", "stock", "local", "technique", "chaufferie",
  "restaurant", "discothèque", "vestiaire", "vestiaires", "sanitaires", "toilettes", "accueil", "réception", "attente", "réunion",
  "atelier", "boutique", "mezzanine", "manger", "bibliothèque", "ascenseur", "patio", "jardin", "piscine", "studio", "archives",
  "cafétéria", "réfectoire", "laverie", "plonge", "office", "comptoir", "suite", "parentale", "cave", "hall", "bar",
  "living", "kitchen", "bedroom", "bathroom", "dining", "closet", "laundry", "storage", "lobby", "hallway", "corridor", "pantry",
  "balcony", "terrace", "toilet", "restroom", "lounge", "basement", "comedor", "cocina", "dormitorio", "habitación", "pasillo",
  "wohnzimmer", "schlafzimmer", "küche", "badezimmer", "soggiorno", "cucina", "camera", "bagno", "corridoio",
];

/** Des mots de plan qui ne nomment pas un espace, et ne sont JAMAIS le nom abîmé d'un espace. */
const PLAN_WORDS = [
  "pilier", "bouche", "poteau", "poutre", "trappe", "gaine", "regard", "niveau", "coupe", "façade", "plancher", "plafond",
  "cloison", "fenêtre", "volet", "porte", "portail", "clôture", "limite", "voirie", "entre", "entretien", "collier", "papier",
];

const fold = (value: string): string => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const ROOMS = new Map(ROOM_WORDS.map((word) => [fold(word), word]));
const KNOWN = new Set([...ROOMS.keys(), ...PLAN_WORDS.map(fold)]);
const isKnown = (key: string): boolean => KNOWN.has(key) || KNOWN.has(key.replace(/[sx]$/, ""));

/** Distance d'édition, abandonnée dès qu'elle dépasse `max`. */
function editDistance(first: string, second: string, max: number): number {
  if (Math.abs(first.length - second.length) > max) return max + 1;
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row += 1) {
    const current = [row];
    let best = row;
    for (let col = 1; col <= second.length; col += 1) {
      const value = Math.min(previous[col] + 1, current[col - 1] + 1, previous[col - 1] + (first[row - 1] === second[col - 1] ? 0 : 1));
      current.push(value);
      if (value < best) best = value;
    }
    if (best > max) return max + 1;
    previous = current;
  }
  return previous[second.length];
}

/** Le nom d'espace dont `token` est la forme abîmée, s'il n'y en a qu'UN ; sinon `null`. */
function repaired(token: string): string | null {
  const key = fold(token);
  if (key.length < 5 || isKnown(key)) return null;
  // Une lettre fausse sur sept, deux sur dix : en deçà, deux mots courts se ressemblent par hasard.
  const allowed = key.length >= 10 ? 2 : key.length >= 7 ? 1 : 0;
  if (allowed > 0) {
    let best: string | null = null, bestDistance = allowed + 1, tie = false;
    for (const [word, canonical] of ROOMS) {
      const distance = editDistance(key, word, allowed);
      if (distance < bestDistance) { best = canonical; bestDistance = distance; tie = false; } else if (distance === bestDistance && distance <= allowed) tie = true;
    }
    if (best && !tie) return best;
  }
  // Un mot COUPÉ par le bord d'un meuble ou d'un mur : le début, long d'au moins 70 %, d'un seul nom.
  const completions = [...ROOMS].filter(([word]) => word.length > key.length && word.startsWith(key) && key.length >= word.length * 0.7);
  return completions.length === 1 ? completions[0][1] : null;
}

const lettersOnly = (token: string): boolean => /^\p{L}+$/u.test(token);
const styled = (canonical: string, like: string): string => (like === like.toUpperCase() ? canonical.toUpperCase() : canonical.charAt(0).toUpperCase() + canonical.slice(1));

/** Le nom lu, ses mots abîmés réparés. Tout ce qui n'est pas reconnu est rendu tel quel. */
export function repairOcrRoomName(text: string): string {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  // Une lettre minuscule isolée en bout de nom est un éclat de trait lu comme un caractère.
  while (tokens.length > 1 && /^[a-z]$/.test(tokens[0])) tokens.shift();
  while (tokens.length > 1 && /^[a-z]$/.test(tokens[tokens.length - 1])) tokens.pop();
  const words: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index], next = tokens[index + 1];
    // UN MOT COUPÉ EN DEUX par un trait : aucune des deux moitiés n'est un mot, leur réunion en est un.
    if (next && lettersOnly(token) && lettersOnly(next) && !isKnown(fold(token)) && !isKnown(fold(next))) {
      const joined = token + next;
      const whole = ROOMS.get(fold(joined)) ?? repaired(joined);
      if (whole) { words.push(styled(whole, token)); index += 1; continue; }
    }
    const fixed = lettersOnly(token) ? repaired(token) : null;
    words.push(fixed ? styled(fixed, token) : token);
  }
  return words.join(" ");
}
