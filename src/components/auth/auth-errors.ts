export const AUTH_ERRORS: Record<string, string> = {
  invalid: "Email ou mot de passe incorrect.",
  IDENTITY_REQUIRED: "Indiquez votre prénom et votre nom (120 caractères maximum). Le téléphone est facultatif : utilisez des chiffres, espaces et le signe +.",
  RATE_LIMITED: "Trop de tentatives. Patientez 15 minutes avant de réessayer.",
  SECURITY: "Le contrôle de sécurité a expiré ou échoué. Rechargez la page et réessayez.",
  GOOGLE_UNAVAILABLE: "La connexion Google n’est pas encore activée. Utilisez votre email.",
  GOOGLE_FAILED: "La connexion Google a échoué. Réessayez ou utilisez votre email.",
  GOOGLE_CANCELLED: "Connexion Google annulée. Vous pouvez réessayer ou utiliser votre email.",
  GOOGLE_LINK_REQUIRED: "Connectez-vous d’abord avec votre mot de passe, puis associez Google dans Paramètres → Connexion Google. Si nécessaire, utilisez « Mot de passe oublié ».",
};
