import { defineConfig } from "vite";

// Relative base keeps the build portable: it works at a domain root,
// under a GitHub Pages project path, and from the local play.mjs server.
export default defineConfig({
  base: "./",
});
