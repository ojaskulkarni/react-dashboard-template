import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The ClientApp builds INTO the MVC host: production output lands in
// demo-host/wwwroot, which the host serves via UseStaticFiles +
// MapFallbackToFile("index.html") — one app, one deploy. In dev, the
// Vite server proxies the controller routes to the running host.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(__dirname, "../wwwroot"),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/Dashboard": "http://localhost:5000",
      "/MasterRecords": "http://localhost:5000",
      "/LinkedRecords": "http://localhost:5000",
      "/Transactions": "http://localhost:5000",
      "/Activity": "http://localhost:5000",
      "/api": "http://localhost:5000",
    },
  },
});
