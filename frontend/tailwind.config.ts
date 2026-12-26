import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        twiggy: {
          50: "#FFF5ED",
          100: "#FFE6D2",
          200: "#FFCAA4",
          500: "#FC8019",
          600: "#E66A07",
          700: "#BD5104",
        },
        leaf: {
          50: "#ECFDF3",
          600: "#15803D",
          700: "#166534",
        },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
