import { defineConfig } from "oxlint";
import { tailwindcss } from "oxlint-tailwindcss/config";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import shadcn from "ultracite/oxlint/shadcn";
import tanstack from "ultracite/oxlint/tanstack";

// Recommended Tailwind rules. `settings` do not survive `extends`, so the
// entry point and the plugin path stay on this root config, beside
// `@shadcn/lint`. jsx-a11y is already on via the Ultracite React preset,
// including the public Visitor pages (`src/routes/index.tsx`, `login.tsx`,
// `__root.tsx`).
const tailwind = tailwindcss();

// Oxlint does not merge `env` from extended presets, so the root config
// carries Ultracite's browser globals and the Node globals this server uses.
export default defineConfig({
  env: {
    ...core.env,
    node: true,
  },
  extends: [core, react, tanstack, shadcn],
  ignorePatterns: [
    ...core.ignorePatterns,
    "**/.nitro",
    "**/artifacts",
    "**/screenshots",
  ],
  jsPlugins: [...shadcn.jsPlugins, ...tailwind.jsPlugins],
  rules: {
    ...tailwind.rules,
  },
  settings: {
    tailwindcss: {
      entryPoint: "src/styles.css",
    },
  },
});
