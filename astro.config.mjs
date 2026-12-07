// @ts-check
import { defineConfig, fontProviders } from "astro/config";

import solidJs from "@astrojs/solid-js";
import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  site: "https://revised.pl",
  integrations: [solidJs()],
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: "Newsreader",
      cssVariable: "--font-newsreader",
      fallbacks: ["serif"],
      styles: ["normal", "italic"],
      weights: ["200 800"],
    },
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
