/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        background: {
          DEFAULT: "#0A0E19",
          dark: "#060911",
          card: "#101728",
          elevated: "#161F36",
          glass: "rgba(16, 23, 40, 0.75)",
        },
        border: {
          subtle: "#1E293B",
          glow: "#334155",
          highlight: "#FF7A1A",
        },
        brand: {
          orange: "#FF7A1A",
          cyan: "#22D3EE",
          crimson: "#FF4D6D",
          amber: "#FFC247",
          purple: "#A78BFA",
          emerald: "#4ADE80",
        },
      },
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        tamil: ["Noto Sans Tamil", "Inter", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 20px -5px rgba(255, 122, 26, 0.3)",
        cyanGlow: "0 0 20px -5px rgba(34, 211, 238, 0.3)",
        card: "0 8px 32px 0 rgba(0, 0, 0, 0.37)",
      },
      backdropBlur: {
        glass: "12px",
      }
    },
  },
  plugins: [],
};

