import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        forest: "#0B1A24",
        charcoal: "#112430",
        earth: "#244A5E",
        olive: "#1E6073",
        sandstone: "#5EC4D4",
        ivory: "#E6F2F5",
        sage: "#8EB4C2",
        copper: "#38B2CE",
      },
      fontFamily: {
        serif: ["var(--font-serif)"],
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
    },
  },
  plugins: [],
};

export default config;
