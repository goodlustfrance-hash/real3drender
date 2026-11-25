import { requireUser } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { objectBlueprint } from "@/lib/object-workshop/blueprint";
import { validateObjectDesign } from "@/lib/object-workshop/design";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    await requireUser();
    if (Number(request.headers.get("content-length")) > 100000)
      return Response.json(
        { error: "Dossier trop volumineux." },
        { status: 413 },
      );
    const reader = request.body?.getReader();
    if (!reader)
      return Response.json({ error: "Création manquante." }, { status: 400 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 100000) {
          await reader.cancel();
          return Response.json(
            { error: "Dossier trop volumineux." },
            { status: 413 },
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    let design;
    try {
      design = validateObjectDesign(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
    } catch (e) {
      return Response.json(
        { error: e instanceof Error ? e.message : "Création invalide." },
        { status: 400 },
      );
    }
    return new Response(new Uint8Array(objectBlueprint(design)), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="dossier-real3drender-creation.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof AuthError
            ? "Connectez-vous pour exporter votre dossier."
            : "Le dossier n’a pas pu être généré.",
      },
      { status: e instanceof AuthError ? 401 : 500 },
    );
  }
}
