import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...ultracite.ignorePatterns,
    "**/.nitro",
    "**/artifacts",
    "**/screenshots",
  ],
  sortTailwindcss: {
    ...ultracite.sortTailwindcss,
    stylesheet: "./src/styles.css",
  },
});
