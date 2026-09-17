// Pure reporting machinery for the path-tracing export: a step journal, a failure
// classifier and a diagnostic builder shared by the export pipeline and the UI modal.
// Every silent ending is a bug: any rejection must surface here as either a
// user-visible cancellation or an explicit failure message.

export type PathStepStatus = 'pending' | 'running' | 'ok' | 'failed' | 'cancelled';
export type PathStep = { id: string; label: string; status: PathStepStatus; startedAt?: number; endedAt?: number; durationMs?: number; detail?: string; error?: string };

/** Ordered journal of pipeline steps. Unknown ids are ignored so the exporter can
 *  mention client-side steps the engine never started. */
export function createStepJournal(clock: () => number = () => performance.now()) {
  const steps: PathStep[] = [];
  const find = (id: string) => steps.find(s => s.id === id);
  return {
    declare(id: string, label: string) { if (!find(id)) steps.push({ id, label, status: 'pending' }); },
    begin(id: string, label?: string) { const s = find(id); if (!s) return; s.status = 'running'; s.startedAt = clock(); if (label) s.label = label; },
    succeed(id: string, detail?: string) { const s = find(id); if (!s) return; s.status = 'ok'; s.endedAt = clock(); s.durationMs = s.startedAt !== undefined ? s.endedAt - s.startedAt : undefined; if (detail) s.detail = detail; },
    fail(id: string, error: string) { const s = find(id); if (!s) return; s.status = 'failed'; s.endedAt = clock(); s.durationMs = s.startedAt !== undefined ? s.endedAt - s.startedAt : undefined; s.error = error; },
    cancelAfter(id: string) { for (const s of steps) if (s.status === 'running' || s.status === 'pending') { if (s.id === id && s.status === 'running') { s.status = 'cancelled'; s.endedAt = clock(); s.durationMs = s.startedAt !== undefined ? s.endedAt - s.startedAt : undefined; } else if (s.status === 'running') { s.status = 'cancelled'; s.endedAt = clock(); s.durationMs = s.startedAt !== undefined ? s.endedAt - s.startedAt : undefined; } else s.status = 'cancelled'; } },
    runningStep(): PathStep | undefined { return [...steps].reverse().find(s => s.status === 'running'); },
    snapshot(): PathStep[] { return steps.map(s => ({ ...s })); },
  };
}
export type StepJournal = ReturnType<typeof createStepJournal>;

export type PathFailureKind = 'cancelled' | 'failed';
export type PathFailure = { kind: PathFailureKind; message: string };

/** Distinguish a genuine user cancellation (bare AbortError, no specific reason) from an
 *  engine abort that carries a real error message (shader, budget, context loss…).
 *  The engine aborts with `controller.abort(new Error(message))`, so the rejection IS
 *  the message; swallowing it because `signal.aborted` became true is the silent-failure
 *  bug this classifier exists to prevent. */
export function classifyPathFailure(error: unknown): PathFailure {
  if (error instanceof DOMException && error.name === 'AbortError' && /^(Calcul annulé|Aborted|The operation was aborted)/i.test(error.message)) return { kind: 'cancelled', message: 'Calcul annulé.' };
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof DOMException && error.name === 'AbortError' && !message) return { kind: 'cancelled', message: 'Calcul annulé.' };
  return { kind: 'failed', message: message || 'Échec du calcul haute qualité.' };
}

/** A result without a usable image is an explicit failure, never a hollow success. */
export function isEmptyPathResult(dataUrl: string | undefined | null): boolean {
  return !dataUrl || !dataUrl.startsWith('data:image/png;base64,') || dataUrl.length < 64;
}

export type PathDiagnostic = {
  timestamp: string;
  userAgent: string;
  outcome: PathFailureKind | 'done' | 'idle';
  message?: string;
  lastProgress?: unknown;
  steps: PathStep[];
  result?: { width: number; height: number; samples: number; preparationMs: number; calculationMs: number; encodingMs: number; stepMs?: Record<string, number> };
  inspection?: unknown;
};

export function buildPathDiagnostic(input: { outcome: PathDiagnostic['outcome']; message?: string; steps: PathStep[]; lastProgress?: unknown; result?: PathDiagnostic['result']; inspection?: unknown; userAgent?: string }): PathDiagnostic {
  return { timestamp: new Date().toISOString(), userAgent: input.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'), outcome: input.outcome, message: input.message, lastProgress: input.lastProgress, steps: input.steps, result: input.result, inspection: input.inspection };
}
