/** Real3DRender · Onyx edition.
 * Tailwind 4 loads this shared palette through @config in globals.css.
 * CSS semantic tokens also serve the existing editors without changing their geometry.
 */
module.exports = {
  theme: {
    extend: {
      colors: {
        onyx: { DEFAULT: "#0A0A0A", matte: "#121212", raised: "#1C1B19" },
        ivory: "#FDFBF7",
        "antique-gold": "#D4AF37",
      },
      fontFamily: {
        editorial: ["var(--font-editorial)", "Georgia", "serif"],
        sans: ["var(--font-inter)", "Arial", "sans-serif"],
      },
      transitionTimingFunction: { editorial: "cubic-bezier(.22,1,.36,1)" },
    },
  },
};
