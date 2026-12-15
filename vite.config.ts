import { defineConfig } from "vite";

// Relative base so the build works from a GitHub Pages project subpath
// (username.github.io/infinite-chess-puzzles/) and anywhere else.
export default defineConfig({
  base: "./",
});
