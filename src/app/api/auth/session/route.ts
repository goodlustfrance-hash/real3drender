import { getSession } from "@/lib/auth/session.ts";

// Endpoint de lecture seule permettant de vérifier qu'une session est bien identifiée
// côté serveur, sans exposer le cookie signé lui-même.
export async function GET() {
  const user = await getSession();
  return Response.json({ user });
}
