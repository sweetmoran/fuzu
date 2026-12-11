import { defineConfig } from "vite";
import { fresh } from "@fresh/plugin-vite";
import { resolve } from "node:path";

const shimPath = resolve(import.meta.dirname!, "utils/client_shims.ts");

export default defineConfig({
  plugins: [fresh()],
  resolve: {
    alias: [
      {
        find: /^npm:\/?preact-render-to-string.*$/,
        replacement: "preact-render-to-string",
        async customResolver(_source, importer, options) {
          if (!options?.ssr) {
            return shimPath;
          }
          return await this.resolve("preact-render-to-string", importer, { skipSelf: true });
        },
      },
      {
        find: /^npm:\/?@opentelemetry\/api.*$/,
        replacement: shimPath,
      },
      {
        find: /^npm:\/?preact(?:@\^?[\d.]+)?(\/.*)?$/,
        replacement: "preact$1",
      },
      {
        find: /^npm:\/?@preact\/signals(?:@\^?[\d.]+)?(\/.*)?$/,
        replacement: "@preact/signals$1",
      },
    ],
  },
});
