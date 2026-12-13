import { isBuiltin } from "node:module";
import { defineConfig } from "vite-plus";

export default defineConfig({
  build: {
    license: { fileName: "licenses.txt" },
    target: "es2024",
    lib: { entry: { index: "src/index.ts", cli: "src/cli.ts" }, formats: ["es"] },
    rolldownOptions: {
      platform: "node",
      external: (id) => isBuiltin(id) || id === "effect",
      output: {
        entryFileNames: "[name].js",
        banner: (chunk) => (chunk.name === "cli" ? "#!/usr/bin/env node" : ""),
      },
    },
  },
  test: { include: ["tests/**/*.test.ts"] },
});
