import type { ProjectPlan } from "../types";
import { validateAndNormalizePlan } from "./plan-analysis.ts";
import { getPlanAnalysisProvider, type PlanAnalysisProvider } from "./plan-analysis-provider.ts";
import { PlanAnalysisCallError, type PlanAnalysisFailureDetails } from "./plan-analysis-call.ts";

export const PLAN_MAX_BYTES = 20 * 1024 * 1024;
export type PlanAnalysisErrorCode = "MISSING_FILE" | "UNSUPPORTED_TYPE" | "FILE_TOO_LARGE" | "INVALID_SIGNATURE" | "PROVIDER_NOT_CONFIGURED" | "INVALID_RESULT" | "PROVIDER_TIMEOUT" | "PROVIDER_FAILED";
/** `details` porte la cause mesurée (phase, tentative, statut HTTP, code fournisseur, durée) : le
 *  message reste fixe pour l'utilisateur, la cause reste inspectable pour le diagnostic. */
export class PlanAnalysisError extends Error { readonly code: PlanAnalysisErrorCode; readonly details?: PlanAnalysisFailureDetails; constructor(code: PlanAnalysisErrorCode, message: string, details?: PlanAnalysisFailureDetails) { super(message); this.name = "PlanAnalysisError"; this.code = code; if (details) this.details = details; } }

/** Traduction d'une erreur de fournisseur en code métier, SANS perdre sa cause. */
export function toPlanAnalysisError(error: unknown): PlanAnalysisError {
	if (error instanceof PlanAnalysisError) return error;
	if (error instanceof PlanAnalysisCallError) {
		if (error.outcome === "timeout") return new PlanAnalysisError("PROVIDER_TIMEOUT", "Le fournisseur a dépassé le délai autorisé.", error.details);
		if (error.outcome === "empty_result" || error.outcome === "invalid_json") return new PlanAnalysisError("INVALID_RESULT", "Le résultat du fournisseur est incomplet ou invalide.", error.details);
		return new PlanAnalysisError("PROVIDER_FAILED", "Le fournisseur d'analyse a échoué.", error.details);
	}
	if (error instanceof Error && error.message === "PLAN_SCHEMA_INVALID") return new PlanAnalysisError("INVALID_RESULT", "Le résultat du fournisseur est incomplet ou invalide.", { phase: "geometry" });
	if (error instanceof Error && (error.message === "ANALYSIS_PROVIDER_INVALID_JSON" || error.message === "ANALYSIS_PROVIDER_EMPTY_RESULT")) return new PlanAnalysisError("INVALID_RESULT", "Le résultat du fournisseur est incomplet ou invalide.");
	if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return new PlanAnalysisError("PROVIDER_TIMEOUT", "Le fournisseur a dépassé le délai autorisé.");
	return new PlanAnalysisError("PROVIDER_FAILED", "Le fournisseur d'analyse a échoué.");
}
// WEBP activé (étape "LAST FUNCTIONAL GAP", point 4) : le pipeline transmet mimeType tel quel dans
// un data URL au fournisseur vision (voir plan-analysis-provider.ts, `data:${mimeType};base64,...`)
// — OpenAI et OpenRouter acceptent tous deux image/webp nativement au même titre que PNG/JPEG,
// donc activer ce type ici suffit à le rendre RÉELLEMENT actif de bout en bout, sans changement de
// pipeline. Signature : conteneur RIFF (bytes 0-3 "RIFF") portant le sous-format "WEBP" (bytes 8-11).
const allowedTypes = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);
const signatures = {
	"application/pdf": (bytes: Uint8Array) => new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-",
	"image/png": (bytes: Uint8Array) => bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71 && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10,
	"image/jpeg": (bytes: Uint8Array) => bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
	"image/webp": (bytes: Uint8Array) => bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP",
};

export interface PlanAnalysisRequest {
	file: File;
	/** Page de la liasse PDF à analyser (ticket « PDF MULTIPAGE »). Absente = page 1. */
	page?: number;
	/** Utilisateur pour qui l'analyse est faite — le propriétaire du projet. Sa configuration
	 *  « plan-analysis » est résolue EXPLICITEMENT (clé personnelle, sinon plateforme) : un job de
	 *  fond n'a pas à retrouver l'utilisateur dans un contexte implicite qu'il peut avoir perdu. */
	userId?: string;
}
export class PlanAnalysisService {
	private readonly providerFactory: (userId?: string) => PlanAnalysisProvider | null;
	constructor(providerFactory: (userId?: string) => PlanAnalysisProvider | null = getPlanAnalysisProvider) { this.providerFactory = providerFactory; }
	private async checkedBytes(file: File): Promise<Uint8Array<ArrayBuffer>> {
		if (!(file instanceof File)) throw new PlanAnalysisError("MISSING_FILE", "Fichier manquant.");
		if (!allowedTypes.has(file.type)) throw new PlanAnalysisError("UNSUPPORTED_TYPE", "Format refusé. Utilisez un PDF, PNG, JPG ou WEBP.");
		if (file.size === 0 || file.size > PLAN_MAX_BYTES) throw new PlanAnalysisError("FILE_TOO_LARGE", "Le fichier doit peser moins de 20 MB.");
		const bytes = new Uint8Array(await file.arrayBuffer());
		if (!signatures[file.type as keyof typeof signatures](bytes)) throw new PlanAnalysisError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
		return bytes;
	}
	/** ENRICHIT un plan déjà mesuré (ticket « FIDÉLITÉ AU PLAN SOURCE ») : noms de pièces et nature
	 *  des ouvertures, en un seul appel. La géométrie reste celle reçue ; un fournisseur qui ne sait
	 *  pas enrichir rend le plan tel quel. */
	async enrich(request: PlanAnalysisRequest & { plan: ProjectPlan; markerNote?: string }): Promise<ProjectPlan> {
		const file = request.file;
		const bytes = await this.checkedBytes(file);
		const provider = this.providerFactory(request.userId);
		if (!provider) throw new PlanAnalysisError("PROVIDER_NOT_CONFIGURED", "Analyse IA non configurée.");
		if (!provider.enrich) return request.plan;
		try { return await provider.enrich({ bytes: bytes.buffer as ArrayBuffer, mimeType: file.type, filename: "plan-upload", plan: request.plan, ...(request.markerNote ? { markerNote: request.markerNote } : {}) }); }
		catch (error) { throw toPlanAnalysisError(error); }
	}
	async analyze(request: PlanAnalysisRequest): Promise<ProjectPlan> {
		const file = request.file;
		const bytes = await this.checkedBytes(file);
		const provider = this.providerFactory(request.userId);
		if (!provider) throw new PlanAnalysisError("PROVIDER_NOT_CONFIGURED", "Analyse IA non configurée.");
		try { return validateAndNormalizePlan(await provider.analyze({ bytes: bytes.buffer, mimeType: file.type, filename: "plan-upload", ...(request.page ? { page: request.page } : {}) })); }
		catch (error) { throw toPlanAnalysisError(error); }
	}
}