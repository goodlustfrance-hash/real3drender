import type { ProjectPlan } from "../types";
import { validateAndNormalizePlan } from "./plan-analysis.ts";
import { getPlanAnalysisProvider, type PlanAnalysisProvider } from "./plan-analysis-provider.ts";

export const PLAN_MAX_BYTES = 20 * 1024 * 1024;
export type PlanAnalysisErrorCode = "MISSING_FILE" | "UNSUPPORTED_TYPE" | "FILE_TOO_LARGE" | "INVALID_SIGNATURE" | "PROVIDER_NOT_CONFIGURED" | "INVALID_RESULT" | "PROVIDER_TIMEOUT" | "PROVIDER_FAILED";
export class PlanAnalysisError extends Error { readonly code: PlanAnalysisErrorCode; constructor(code: PlanAnalysisErrorCode, message: string) { super(message); this.name = "PlanAnalysisError"; this.code = code; } }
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
}
export class PlanAnalysisService {
	private readonly providerFactory: () => PlanAnalysisProvider | null;
	constructor(providerFactory: () => PlanAnalysisProvider | null = getPlanAnalysisProvider) { this.providerFactory = providerFactory; }
	async analyze(request: PlanAnalysisRequest): Promise<ProjectPlan> {
		const file = request.file;
		if (!(file instanceof File)) throw new PlanAnalysisError("MISSING_FILE", "Fichier manquant.");
		if (!allowedTypes.has(file.type)) throw new PlanAnalysisError("UNSUPPORTED_TYPE", "Format refusé. Utilisez un PDF, PNG, JPG ou WEBP.");
		if (file.size === 0 || file.size > PLAN_MAX_BYTES) throw new PlanAnalysisError("FILE_TOO_LARGE", "Le fichier doit peser moins de 20 MB.");
		const bytes = new Uint8Array(await file.arrayBuffer());
		if (!signatures[file.type as keyof typeof signatures](bytes)) throw new PlanAnalysisError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
		const provider = this.providerFactory();
		if (!provider) throw new PlanAnalysisError("PROVIDER_NOT_CONFIGURED", "Analyse IA non configurée.");
		try { return validateAndNormalizePlan(await provider.analyze({ bytes: bytes.buffer, mimeType: file.type, filename: "plan-upload", ...(request.page ? { page: request.page } : {}) })); }
		catch (error) { if (error instanceof PlanAnalysisError) throw error; if (error instanceof Error && error.message === "PLAN_SCHEMA_INVALID") throw new PlanAnalysisError("INVALID_RESULT", "Le résultat du fournisseur est incomplet ou invalide."); if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new PlanAnalysisError("PROVIDER_TIMEOUT", "Le fournisseur a dépassé le délai autorisé."); throw new PlanAnalysisError("PROVIDER_FAILED", "Le fournisseur d'analyse a échoué."); }
	}
}