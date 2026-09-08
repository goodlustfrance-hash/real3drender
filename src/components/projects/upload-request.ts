import { type UploadFailure } from "@/lib/projects/upload-errors";

// L'ENVOI D'UN DOCUMENT, AVEC SA PROGRESSION RÉELLE.
//
// `fetch` ne sait pas rendre compte des octets ENVOYÉS : il n'expose que la réception. Pour un
// fichier de 17 Mo, cela signifie plusieurs dizaines de secondes sans le moindre signe de vie.
// XMLHttpRequest, lui, émet `upload.onprogress` — c'est la seule raison de son emploi ici.
//
// Le statut est lu AVANT le corps : une page d'erreur HTML de proxy (413 nginx) ne doit jamais
// être confondue avec une panne réseau parce que `JSON.parse` a échoué dessus.

export interface UploadOutcome {
  ok: boolean;
  status: number;
  payload: Record<string, unknown> | null;
  failure: UploadFailure | null;
}

export function uploadProjectDocument(params: {
  projectId: string;
  file: File;
  onProgress?: (loaded: number, total: number | null) => void;
}): Promise<UploadOutcome> {
  const { projectId, file, onProgress } = params;
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", `/api/projects/${projectId}/documents`);
    request.upload.onprogress = (event) => onProgress?.(event.loaded, event.lengthComputable ? event.total : null);
    request.onload = () => {
      const status = request.status;
      // Le corps n'est lu comme du JSON que si le serveur l'annonce : sinon on garde le statut, qui
      // est l'information sûre.
      const type = request.getResponseHeader("content-type") ?? "";
      let payload: Record<string, unknown> | null = null;
      if (type.includes("application/json")) {
        try { payload = JSON.parse(request.responseText) as Record<string, unknown>; } catch { payload = null; }
      }
      if (status >= 200 && status < 300) { resolve({ ok: true, status, payload, failure: null }); return; }
      const serverMessage = typeof payload?.error === "string" ? payload.error : null;
      resolve({ ok: false, status, payload, failure: { kind: "http", status, serverMessage, filename: file.name, fileBytes: file.size } });
    };
    // AUCUNE réponse reçue : le seul cas où le réseau est réellement en cause.
    request.onerror = () => resolve({ ok: false, status: 0, payload: null, failure: { kind: "network" } });
    request.onabort = () => resolve({ ok: false, status: 0, payload: null, failure: { kind: "aborted" } });
    const form = new FormData();
    form.append("documents", file);
    request.send(form);
  });
}
