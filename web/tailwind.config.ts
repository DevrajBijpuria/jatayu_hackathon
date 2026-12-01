import type { Config } from "tailwindcss";

// Every colour is a CSS variable (globals.css) so light and dark themes share one set of names.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: token("bg"),
        surface: token("surface"),
        muted: token("muted"),
        line: token("line"),
        fg: token("fg"),
        subtle: token("subtle"),
        brand: { DEFAULT: token("brand"), fg: token("brand-fg"), soft: token("brand-soft") },
        accent: { DEFAULT: token("accent"), hover: token("accent-hover"), fg: token("accent-fg"), soft: token("accent-soft") },
        nav: { DEFAULT: token("nav"), fg: token("nav-fg"), dim: token("nav-dim"), active: token("nav-active") },
        ok: { DEFAULT: token("ok"), soft: token("ok-soft") },
        warn: { DEFAULT: token("warn"), soft: token("warn-soft") },
        bad: { DEFAULT: token("bad"), soft: token("bad-soft") },
        focus: token("focus"),
      },
      fontFamily: {
        sans: ["var(--font-plex-sans)", "var(--font-plex-deva)", "system-ui", "sans-serif"],
        mono: ["var(--font-plex-mono)", "ui-monospace", "monospace"],
      },
      // One type scale for the whole app (rem-based so text scales to 200%).
      fontSize: {
        xs: ["0.75rem", { lineHeight: "1rem" }],
        sm: ["0.875rem", { lineHeight: "1.375rem" }],
        base: ["1rem", { lineHeight: "1.625rem" }],
        lg: ["1.125rem", { lineHeight: "1.75rem" }],
        xl: ["1.375rem", { lineHeight: "1.875rem" }],
        "2xl": ["1.75rem", { lineHeight: "2.25rem" }],
      },
      maxWidth: { page: "72rem" },
      transitionDuration: { DEFAULT: "150ms" },
    },
  },
  plugins: [],
};

export default config;
