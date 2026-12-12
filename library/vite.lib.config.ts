// Library build for @ojaskulkarni/dashboard-ui — the same Vite library
// setup @ojaskulkarni/portal-ui uses: Vite bundles the package, tsc
// emits the type declarations. Host projects keep their own Vite app
// setup; this config is only for building the library itself.
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "dashboard-ui.js",
    },
    rollupOptions: {
      external: ["react", "react-dom", "recharts"],
      output: { globals: { react: "React", "react-dom": "ReactDOM", recharts: "Recharts" } },
    },
    outDir: "dist",
    emptyOutDir: true,
  },
});
