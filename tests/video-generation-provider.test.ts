import assert from "node:assert/strict";
import test from "node:test";
import { describeConfiguredVideoGenerationProvider, describeOpenRouterVideoGenerationProvider, OpenRouterVideoGenerationProvider, getVideoGenerationProvider, DEFAULT_OPENROUTER_VIDEO_MODEL } from "../src/lib/video/video-generation-provider.ts";
import type { VideoGenerationRequest } from "../src/lib/video/types.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Aucun appel réseau réel : fetch est systématiquement remplacé, OPENROUTER_API_KEY ne contient
// jamais qu'une valeur factice locale à chaque test (même principe que
// photo-redesign-provider.test.ts/image-render-provider.test.ts).
const FAKE_API_KEY = "sk-or-test-fake-key-never-sent-anywhere-real";
const REFERENCE_IMAGE = "data:image/jpeg;base64,/9j/aaaa-vraie-photo-secrete";
const VIDEO_BYTES_B64 = Buffer.from("fake-mp4-bytes").toString("base64");

const INPUT: VideoGenerationRequest = { source: { kind: "photo", projectId: "project-1", versionId: null }, referenceImage: REFERENCE_IMAGE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "secret-marker-xyz" };

// Intervalle de sondage/délai TOUJOURS raccourcis dans ces tests (voir FAST_ENV) : le comportement
// réel (5s entre deux sondages, jusqu'à 4 minutes) n'a aucune raison d'être attendu ici — seule la
// LOGIQUE de sondage est testée, jamais son minutage réel.
const FAST_ENV = { PHOTO_REDESIGN_PROVIDER: undefined, VIDEO_GENERATION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, VIDEO_GENERATION_POLL_INTERVAL_MS: "1", VIDEO_GENERATION_TIMEOUT_MS: "2000" };

// --- Sélection du provider : activation EXPLICITE obligatoire ---------------------------------------

test("describeConfiguredVideoGenerationProvider renvoie null si VIDEO_GENERATION_PROVIDER n'est pas défini, MÊME si OPENROUTER_API_KEY est déjà configurée pour une autre capacité", () => withEnv({ VIDEO_GENERATION_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(describeConfiguredVideoGenerationProvider(), null);
}));

test("describeConfiguredVideoGenerationProvider renvoie null si VIDEO_GENERATION_PROVIDER=openrouter mais qu'aucune clé n'est configurée", () => withEnv({ VIDEO_GENERATION_PROVIDER: "openrouter", OPENROUTER_API_KEY: undefined }, async () => {
  assert.equal(describeConfiguredVideoGenerationProvider(), null);
}));

test("describeConfiguredVideoGenerationProvider est configuré uniquement avec l'activation explicite ET la clé, modèle par défaut bytedance/seedance-1-5-pro si non précisé", () => withEnv({ VIDEO_GENERATION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, VIDEO_GENERATION_MODEL: undefined }, async () => {
  assert.deepEqual(describeConfiguredVideoGenerationProvider(), { provider: "openrouter", model: DEFAULT_OPENROUTER_VIDEO_MODEL });
}));

test("un VIDEO_GENERATION_MODEL explicite remplace le modèle par défaut", () => withEnv({ VIDEO_GENERATION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, VIDEO_GENERATION_MODEL: "autre/modele" }, async () => {
  assert.deepEqual(describeOpenRouterVideoGenerationProvider(), { provider: "openrouter", model: "autre/modele" });
}));

test("getVideoGenerationProvider() renvoie null tant que la capacité n'est pas explicitement configurée", () => withEnv({ VIDEO_GENERATION_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(getVideoGenerationProvider(), null);
}));

// --- OpenRouterVideoGenerationProvider : cycle asynchrone soumission -> sondage -> téléchargement --

function fastFetchSequence(handlers: { submit?: () => Response | Promise<Response>; poll?: () => Response | Promise<Response>; download?: () => Response | Promise<Response> }) {
  let pollCalls = 0;
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (href === "https://openrouter.ai/api/v1/videos") return (handlers.submit ?? (() => jsonResponse(200, {})))();
    if (href.includes("/content")) return (handlers.download ?? (() => new Response("fake-bytes")))();
    if (href.startsWith("https://openrouter.ai/api/v1/videos/")) { pollCalls += 1; return (handlers.poll ?? (() => jsonResponse(200, { status: "completed" })))(); }
    throw new Error(`URL inattendue dans le test : ${href} (init=${JSON.stringify(init?.method)})`);
  };
  return { fetchImpl, pollCalls: () => pollCalls };
}

test("generate() : succès — soumission puis sondage jusqu'à 'completed' puis téléchargement, image de référence transmise en frame_images", () => withEnv(FAST_ENV, () => {
  let submittedBody: Record<string, unknown> | null = null;
  const { fetchImpl } = fastFetchSequence({
    submit: () => { return jsonResponse(202, { id: "job-1", polling_url: "https://openrouter.ai/api/v1/videos/job-1", status: "pending" }); },
    poll: () => jsonResponse(200, { id: "job-1", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-1/content?index=0"] }),
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  const capturingFetch = async (url: string | URL | Request, init?: RequestInit) => {
    if ((typeof url === "string" ? url : url.toString()) === "https://openrouter.ai/api/v1/videos") submittedBody = JSON.parse(String(init?.body));
    if (String(url).includes("/content")) assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${FAKE_API_KEY}`, "OpenRouter content requires authentication");
    return fetchImpl(url, init);
  };
  return withMockedFetch(capturingFetch as typeof fetch, async () => {
    const result = await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(result.video, `data:video/mp4;base64,${VIDEO_BYTES_B64}`);
    assert.equal(result.providerName, "openrouter");
    assert.equal(submittedBody?.duration, 5);
    assert.equal(submittedBody?.aspect_ratio, "16:9");
    const frameImages = submittedBody?.frame_images as Array<{ type?: string; image_url?: { url?: string }; frame_type?: string }>;
    assert.equal(frameImages?.[0]?.image_url?.url, REFERENCE_IMAGE);
    assert.equal(frameImages?.[0]?.type, "image_url");
    assert.equal(frameImages?.[0]?.frame_type, "first_frame");
    assert.ok(String(submittedBody?.prompt).includes("secret-marker-xyz"));
    assert.equal(result.costUsd, undefined);
    assert.equal(result.durationSeconds, undefined);
  });
}));

// --- Métadonnées (PATCH FINAL VIDEO) : usage.cost extrait quand présent, jamais inventé sinon ------

test("generate() : usage.cost présent sur la réponse 'completed' est extrait dans costUsd", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-cost", polling_url: "https://openrouter.ai/api/v1/videos/job-cost", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-cost", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-cost/content"], usage: { cost: 0.1153, is_byok: false } }),
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    const result = await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(result.costUsd, 0.1153);
  });
}));

test("generate() : usage.cost absent sur la réponse 'completed' laisse costUsd undefined, jamais inventé", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-nocost", polling_url: "https://openrouter.ai/api/v1/videos/job-nocost", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-nocost", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-nocost/content"] }),
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    const result = await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(result.costUsd, undefined);
  });
}));

test("generate() : usage.cost non numérique (forme inattendue) laisse costUsd undefined plutôt que de propager une valeur invalide", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-badcost", polling_url: "https://openrouter.ai/api/v1/videos/job-badcost", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-badcost", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-badcost/content"], usage: { cost: "0.11" } }),
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    const result = await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(result.costUsd, undefined);
  });
}));

test("generate() : durationSeconds n'est jamais extrait, même sur une réponse 'completed' portant des champs supplémentaires (duration/resolution) — l'API réelle ne les expose pas, jamais une valeur inventée", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-dur", polling_url: "https://openrouter.ai/api/v1/videos/job-dur", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-dur", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-dur/content"], duration: 5, resolution: "480p", usage: { cost: 0.1153 } }),
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    const result = await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(result.durationSeconds, undefined);
    assert.equal(result.costUsd, 0.1153);
  });
}));

test("generate() : sans referenceImage résolue, lève VIDEO_INVALID_INPUT sans jamais appeler fetch", () => withEnv(FAST_ENV, () => withMockedFetch(
  async () => { throw new Error("fetch ne doit jamais être appelé"); },
  async () => { const withoutImage = { source: INPUT.source, mode: INPUT.mode, style: INPUT.style, duration: INPUT.duration, format: INPUT.format, prompt: INPUT.prompt }; await assert.rejects(() => new OpenRouterVideoGenerationProvider().generate(withoutImage as VideoGenerationRequest), /VIDEO_INVALID_INPUT/); },
)));

test("generate() : provider non configuré lève VIDEO_PROVIDER_NOT_CONFIGURED sans appeler fetch", () => withEnv({ VIDEO_GENERATION_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new Error("fetch ne doit jamais être appelé"); },
  async () => { await assert.rejects(() => new OpenRouterVideoGenerationProvider().generate(INPUT), /VIDEO_PROVIDER_NOT_CONFIGURED/); },
)));

test("generate() : plusieurs sondages 'pending'/'in_progress' avant 'completed' sont gérés (boucle de sondage réelle)", () => withEnv(FAST_ENV, () => {
  let pollCount = 0;
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-2", polling_url: "https://openrouter.ai/api/v1/videos/job-2", status: "pending" }),
    poll: () => { pollCount += 1; return pollCount < 3 ? jsonResponse(200, { id: "job-2", status: "in_progress" }) : jsonResponse(200, { id: "job-2", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-2/content"] }); },
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    const result = await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(result.video, `data:video/mp4;base64,${VIDEO_BYTES_B64}`);
    assert.ok(pollCount >= 3);
  });
}));

test("generate() : le job échoue côté fournisseur ('failed') : VIDEO_PROVIDER_FAILED_GENERATION, jamais un résultat simulé", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-3", polling_url: "https://openrouter.ai/api/v1/videos/job-3", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-3", status: "failed" }),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    await assert.rejects(() => new OpenRouterVideoGenerationProvider().generate(INPUT), /VIDEO_PROVIDER_FAILED_GENERATION/);
  });
}));

test("generate() : le job est 'cancelled'/'expired' côté fournisseur : VIDEO_PROVIDER_FAILED_GENERATION immédiat, jamais une attente jusqu'au timeout", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-3b", polling_url: "https://openrouter.ai/api/v1/videos/job-3b", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-3b", status: "cancelled" }),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    await assert.rejects(() => new OpenRouterVideoGenerationProvider().generate(INPUT), /VIDEO_PROVIDER_FAILED_GENERATION/);
  });
}));

test("generate() : délai dépassé (le job reste 'pending' indéfiniment) : VIDEO_PROVIDER_TIMEOUT", () => withEnv({ ...FAST_ENV, VIDEO_GENERATION_TIMEOUT_MS: "20", VIDEO_GENERATION_POLL_INTERVAL_MS: "5" }, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-4", polling_url: "https://openrouter.ai/api/v1/videos/job-4", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-4", status: "pending" }),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    await assert.rejects(() => new OpenRouterVideoGenerationProvider().generate(INPUT), /VIDEO_PROVIDER_TIMEOUT/);
  });
}));

test("generate() : une réponse de soumission HTTP en erreur lève une erreur portant le statut", () => withEnv(FAST_ENV, () => withMockedFetch(
  async () => jsonResponse(429, { error: "rate limited upstream" }),
  async () => { await assert.rejects(() => new OpenRouterVideoGenerationProvider().generate(INPUT), /VIDEO_PROVIDER_FAILED_429/); },
)));

test("generate() : une complétion sans unsigned_urls utilise le contenu canonique du job", () => withEnv(FAST_ENV, () => {
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-5", polling_url: "https://openrouter.ai/api/v1/videos/job-5", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-5", status: "completed" }),
  });
  return withMockedFetch(fetchImpl as typeof fetch, async () => {
    assert.equal((await new OpenRouterVideoGenerationProvider().generate(INPUT)).video, `data:video/mp4;base64,${Buffer.from("fake-bytes").toString("base64")}`);
  });
}));

test("generate() : n'envoie jamais la clé API dans le corps de la requête de soumission", () => withEnv(FAST_ENV, () => {
  let submittedBody: Record<string, unknown> | null = null;
  const { fetchImpl } = fastFetchSequence({
    submit: () => jsonResponse(202, { id: "job-6", polling_url: "https://openrouter.ai/api/v1/videos/job-6", status: "pending" }),
    poll: () => jsonResponse(200, { id: "job-6", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-6/content"] }),
    download: () => new Response(Buffer.from(VIDEO_BYTES_B64, "base64")),
  });
  const capturingFetch = async (url: string | URL | Request, init?: RequestInit) => {
    if ((typeof url === "string" ? url : url.toString()) === "https://openrouter.ai/api/v1/videos") submittedBody = JSON.parse(String(init?.body));
    return fetchImpl(url, init);
  };
  return withMockedFetch(capturingFetch as typeof fetch, async () => {
    await new OpenRouterVideoGenerationProvider().generate(INPUT);
    assert.equal(JSON.stringify(submittedBody).includes(FAKE_API_KEY), false);
  });
}));

test('explicit credentials keep the selected model and send ordered first and last frames',()=>withEnv(FAST_ENV,()=>{
  let sent:{model:string;frame_images:Array<{frame_type:string;image_url:{url:string}}>}={model:'',frame_images:[]};
  const {fetchImpl}=fastFetchSequence({submit:()=>jsonResponse(202,{id:'two-frames'}),poll:()=>jsonResponse(200,{status:'completed'}),download:()=>new Response('bytes')});
  return withMockedFetch((async(url,init)=>{if(String(url)==='https://openrouter.ai/api/v1/videos'){sent=JSON.parse(String(init?.body));assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer chosen-key');}return fetchImpl(url,init);}) as typeof fetch,async()=>{
    const provider=new OpenRouterVideoGenerationProvider({apiKey:'chosen-key',model:'google/veo-3.1'});
    await provider.generate({...INPUT,endImage:'data:image/png;base64,END',duration:8});assert.equal(sent.model,'google/veo-3.1');assert.deepEqual(sent.frame_images.map(v=>v.frame_type),['first_frame','last_frame']);assert.equal(sent.frame_images[1].image_url.url,'data:image/png;base64,END');
  });
}));
