import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { getContentSecurityPolicy } from "./electron/security.ts";

function injectProductionCspMeta() {
  return {
    name: "inject-production-csp-meta",
    apply: "build" as const,
    transformIndexHtml(html: string) {
      const csp = getContentSecurityPolicy({ isPackaged: true, delivery: "meta" });
      const metaTag = `    <meta http-equiv="Content-Security-Policy" content="${csp}" />`;
      return html.replace(
        /<meta name="viewport" content="width=device-width, initial-scale=1.0" \/>/,
        `<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n${metaTag}`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), injectProductionCspMeta()],
  base: "./",
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "electron/**/*.test.ts"],
  },
});
