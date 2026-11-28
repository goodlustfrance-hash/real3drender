// LE PROCESSUS DE LECTURE (voir pool.ts). Lancé par le site, il reçoit une page, la lit, renvoie la
// lecture. Il n'a ni session, ni base, ni clé : il ne voit que les octets qu'on lui confie.
import { describeFailure, READING_OPERATIONS, type ReadingOperation } from "./operations.ts";
import type { WorkerReply, WorkerRequest } from "./pool.ts";

const reply = (message: WorkerReply) => { process.send?.(message); };
const waiting = new Map<number, (value: unknown) => void>();

process.on("message", (message: WorkerRequest) => {
  if (message.type === "callback-result") { waiting.get(message.id)?.(message.value); waiting.delete(message.id); return; }
  const { id, operation, input, callback } = message;
  const read = READING_OPERATIONS[operation as ReadingOperation] as ((input: unknown, ask?: () => Promise<unknown>) => Promise<unknown>) | undefined;
  if (!read) { reply({ type: "result", id, ok: false, error: { name: "Error", message: `Lecture inconnue : ${operation}` } }); return; }
  // La seule question que le lecteur pose en route (la compréhension visuelle d'une page) repart
  // vers le site : c'est lui qui a la session et l'accord de l'utilisateur.
  const ask = callback ? () => new Promise<unknown>((resolve) => { waiting.set(id, resolve); reply({ type: "callback", id }); }) : undefined;
  Promise.resolve().then(() => read(input, ask)).then(
    (value) => reply({ type: "result", id, ok: true, value }),
    (error: unknown) => reply({ type: "result", id, ok: false, error: describeFailure(error) }),
  );
});

// Le site s'est arrêté : ce processus n'a plus de raison d'être.
process.on("disconnect", () => process.exit(0));
reply({ type: "ready" });
