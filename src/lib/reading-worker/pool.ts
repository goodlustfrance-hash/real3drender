// LA LECTURE D'UN PLAN NE DOIT JAMAIS FIGER LE SITE (ticket « LE SITE NE S'AFFICHE PLUS »).
//
// MESURÉ EN PRODUCTION : pendant la lecture d'un dossier de seize pages, plus aucune page du site ne
// répondait — jusqu'à plus de 90 secondes d'affilée — puis tout revenait (0,6 s) dès la lecture
// finie. Lire un plan est un calcul : mesurer des milliers de traits, rendre une page en image,
// reconnaître son texte. Fait dans le processus qui sert le site, ce calcul l'occupe entièrement,
// et tous les visiteurs attendent — pas seulement celui qui a lancé la lecture.
//
// Les lectures partent donc dans UN PROCESSUS À PART, lancé à la demande et arrêté quand il ne sert
// plus. Le site lui envoie la page, reste disponible, et reçoit la lecture. Une page qui épuiserait
// la mémoire fait tomber ce processus-là — la lecture échoue et le dit — jamais le site.
//
// TROIS RÈGLES :
//   1. Une lecture à la fois : deux dossiers lus ensemble ne se disputent ni le processeur ni la
//      mémoire, le second attend son tour.
//   2. Si le processus de lecture ne DÉMARRE pas (environnement qui ne le permet pas), la lecture se
//      fait sur place, comme avant : plus lent pour le site, mais jamais « impossible ».
//   3. S'il tombe PENDANT une lecture, cette lecture échoue avec sa raison ; elle n'est pas refaite
//      sur place — ce qui l'a fait tomber ferait tomber le site.
import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";

/** Ce que le processus de lecture renvoie pour un refus : de quoi le reconstruire à l'identique. */
export interface WorkerFailure { name: string; message: string; code?: string; detail?: string; sourceKind?: string }

export type WorkerRequest =
  | { type: "call"; id: number; operation: string; input: unknown; callback: boolean }
  | { type: "callback-result"; id: number; value: unknown };
export type WorkerReply =
  | { type: "ready" }
  | { type: "result"; id: number; ok: true; value: unknown }
  | { type: "result"; id: number; ok: false; error: WorkerFailure }
  | { type: "callback"; id: number };

/** Le strict nécessaire d'un processus enfant : de quoi le remplacer par une doublure dans un test. */
export interface WorkerProcess {
  send(message: WorkerRequest): void;
  on(event: "message", listener: (message: WorkerReply) => void): void;
  on(event: "exit", listener: () => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  kill(): void;
}

export interface ReadingPool {
  /** Fait lire `input` par le processus à part. `local` est la même lecture, sur place : elle ne
   *  sert que si ce processus ne peut pas démarrer. `callback` répond à la seule question que le
   *  lecteur peut poser en cours de route (la compréhension visuelle d'une page). */
  run<Result>(operation: string, input: unknown, local: () => Promise<Result>, callback?: () => Promise<unknown>): Promise<Result>;
  /** Arrête le processus de lecture, s'il tourne. */
  stop(): void;
}

export const READ_TIMEOUT_MS = 10 * 60 * 1000;
export const IDLE_STOP_MS = 2 * 60 * 1000;
/** Après un démarrage raté, on ne réessaie pas à chaque page : on lit sur place pendant ce délai. */
export const UNAVAILABLE_RETRY_MS = 5 * 60 * 1000;

interface Pending { id: number; operation: string; input: unknown; local: () => Promise<unknown>; callback?: () => Promise<unknown>; resolve: (value: unknown) => void; reject: (error: unknown) => void }

export function createReadingPool(settings: {
  /** Lance le processus de lecture ; `null` : impossible ici. */
  start: () => WorkerProcess | null;
  /** Reconstruit le refus d'origine (sa classe, son code) à partir de ce qui a traversé. */
  revive?: (failure: WorkerFailure) => unknown;
  timeoutMs?: number;
  idleMs?: number;
  retryMs?: number;
  now?: () => number;
  log?: (message: string) => void;
}): ReadingPool {
  const now = settings.now ?? (() => Date.now());
  const timeoutMs = settings.timeoutMs ?? READ_TIMEOUT_MS;
  const idleMs = settings.idleMs ?? IDLE_STOP_MS;
  const retryMs = settings.retryMs ?? UNAVAILABLE_RETRY_MS;
  const revive = settings.revive ?? ((failure: WorkerFailure) => Object.assign(new Error(failure.message), { name: failure.name }));
  const queue: Pending[] = [];
  let child: WorkerProcess | null = null;
  let ready = false;
  let current: Pending | null = null;
  let unavailableUntil = 0;
  let nextId = 1;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let callTimer: ReturnType<typeof setTimeout> | null = null;

  const clear = (timer: ReturnType<typeof setTimeout> | null) => { if (timer) clearTimeout(timer); };
  const settle = () => { clear(callTimer); callTimer = null; current = null; };

  const locally = (pending: Pending) => { pending.local().then(pending.resolve, pending.reject); };

  /** Le processus n'est plus là : ce qui était en cours échoue ou repart sur place, selon la règle. */
  const lost = (reason: string) => {
    const wasReady = ready;
    const interrupted = current;
    child = null; ready = false; settle();
    clear(idleTimer); idleTimer = null;
    if (!wasReady) {
      // Jamais démarré : l'environnement ne le permet pas. Tout se lit sur place pendant un moment.
      unavailableUntil = now() + retryMs;
      settings.log?.(`[lecture] processus de lecture indisponible (${reason}) : lecture sur place.`);
      if (interrupted) locally(interrupted);
      for (const pending of queue.splice(0)) locally(pending);
      return;
    }
    if (interrupted) {
      settings.log?.(`[lecture] processus de lecture arrêté pendant « ${interrupted.operation} » (${reason}).`);
      interrupted.reject(new Error("La lecture de cette page a été interrompue (mémoire ou durée dépassée)."));
    }
    pump();
  };

  const launch = (): boolean => {
    if (child) return true;
    if (now() < unavailableUntil) return false;
    let started: WorkerProcess | null = null;
    try { started = settings.start(); } catch { started = null; }
    if (!started) { unavailableUntil = now() + retryMs; settings.log?.("[lecture] processus de lecture indisponible : lecture sur place."); return false; }
    child = started;
    const mine = started;
    started.on("message", (message) => {
      if (child !== mine) return;
      if (message.type === "ready") { ready = true; pump(); return; }
      if (!current || message.id !== current.id) return;
      if (message.type === "callback") {
        const asked = current;
        Promise.resolve().then(() => asked.callback?.() ?? null).catch(() => null).then((value) => {
          if (child === mine && current === asked) mine.send({ type: "callback-result", id: asked.id, value });
        });
        return;
      }
      const done = current;
      settle();
      if (message.ok) done.resolve(message.value); else done.reject(revive(message.error));
      pump();
    });
    started.on("exit", () => { if (child === mine) lost("arrêt du processus"); });
    started.on("error", (error) => { if (child === mine) lost(error.message); });
    return true;
  };

  function pump() {
    if (current) return;
    const next = queue[0];
    if (!next) {
      // Plus rien à lire : le processus est rendu au système après un moment d'inactivité.
      if (child && ready && !idleTimer) idleTimer = setTimeout(() => { idleTimer = null; if (!current && queue.length === 0) stop(); }, idleMs);
      return;
    }
    if (!launch()) { for (const pending of queue.splice(0)) locally(pending); return; }
    if (!ready || !child) return;
    clear(idleTimer); idleTimer = null;
    queue.shift();
    current = next;
    const running = child;
    callTimer = setTimeout(() => {
      // Une lecture qui ne finit pas : le processus est arrêté, la lecture échoue, la file continue.
      if (current !== next) return;
      settings.log?.(`[lecture] « ${next.operation} » dépasse ${Math.round(timeoutMs / 1000)} s : processus arrêté.`);
      child = null; ready = false; settle();
      try { running.kill(); } catch { /* déjà arrêté */ }
      next.reject(new Error("La lecture de cette page a été interrompue (mémoire ou durée dépassée)."));
      pump();
    }, timeoutMs);
    try {
      running.send({ type: "call", id: next.id, operation: next.operation, input: next.input, callback: Boolean(next.callback) });
    } catch (error) {
      lost(error instanceof Error ? error.message : "envoi impossible");
    }
  }

  function stop() {
    const running = child;
    child = null; ready = false;
    clear(idleTimer); idleTimer = null;
    if (running) { try { running.kill(); } catch { /* déjà arrêté */ } }
  }

  return {
    run<Result>(operation: string, input: unknown, local: () => Promise<Result>, callback?: () => Promise<unknown>): Promise<Result> {
      return new Promise<Result>((resolve, reject) => {
        queue.push({ id: nextId++, operation, input, local, ...(callback ? { callback } : {}), resolve: resolve as (value: unknown) => void, reject });
        pump();
      });
    },
    stop,
  };
}

/** Le vrai processus : le même Node que le site, sur le fichier d'entrée des lectures. Les messages
 *  voyagent en sérialisation « advanced » : octets d'un PDF et tableaux typés passent tels quels. */
export function startNodeWorker(entry: string): WorkerProcess | null {
  if (!existsSync(entry)) return null;
  const child = nodeSpawn(process.execPath, ["--experimental-strip-types", "--no-warnings", entry], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
    serialization: "advanced",
    env: process.env,
  });
  return {
    send: (message) => { child.send(message); },
    on: (event: "message" | "exit" | "error", listener: ((message: WorkerReply) => void) | (() => void) | ((error: Error) => void)) => { child.on(event, listener as (...args: unknown[]) => void); },
    kill: () => { child.kill("SIGKILL"); },
  };
}
