import { createContactHandler } from "../../../lib/contact/contact-handler.ts";
import { contactRateLimit } from "../../../lib/ai-guard/rate-limiter.ts";
import { emailSender } from "../../../lib/email/email-sender.ts";

// La logique elle-même vit dans contact-handler.ts (testable en Node nu) : ce fichier ne fait
// qu'assembler le limiteur par IP réel et l'expéditeur d'email réel (Resend si configuré).
export const POST = createContactHandler({ rateLimit: contactRateLimit, sender: emailSender, contactAddress: "contact@real3drender.com" });
