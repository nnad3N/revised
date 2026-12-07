import { defineConfig } from "oxfmt";

export default defineConfig({
  astro: true,
  sortTailwindcss: {
    stylesheet: "./src/styles/global.css",
  },
  ignorePatterns: ["nub.lock"],
});
