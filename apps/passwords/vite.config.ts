import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { effect } from "svelte-effect-runtime/compiler";
import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => {
  const extension = mode === "extension";
  return {
    base: "./",
    publicDir: extension ? "extension" : false,
    plugins: [
      ...effect(),
      svelte({ compilerOptions: { experimental: { async: true } } }),
      {
        name: "passwords-notices",
        apply: "build",
        generateBundle() {
          const documents = [
            "../../LICENSE",
            "../site/static/passwords-notices.txt",
            "../site/src/lib/assets/tabler/LICENSE",
          ];
          this.emitFile({
            type: "asset",
            fileName: "NOTICES.txt",
            source: documents.map((path) => readFileSync(path, "utf8")).join("\n\n"),
          });
        },
      },
      extension && {
        name: "passwords-chrome-archive",
        apply: "build",
        closeBundle() {
          const root = "dist/chrome";
          const files = readdirSync(root, { recursive: true, withFileTypes: true })
            .filter((file) => file.isFile())
            .map((file) => join(file.parentPath, file.name))
            .sort()
            .map((path) => [
              path.slice(root.length + 1).replaceAll("\\\\", "/"),
              readFileSync(path),
            ]);
          writeFileSync(
            "dist/artisan-passwords-chrome.zip",
            zipSync(Object.fromEntries(files), { mtime: new Date(2000, 0, 1) }),
          );
        },
      },
    ],
    resolve: { dedupe: ["svelte", "effect", "svelte-effect-runtime"] },
    build: {
      license: { fileName: "licenses.txt" },
      target: "es2024",
      outDir: extension ? "dist/chrome" : "dist/client",
      emptyOutDir: true,
      rolldownOptions: extension
        ? {
            input: {
              index: "index.html",
              background: "src/chrome/background.ts",
              suggestions: "src/chrome/suggestions/site.ts",
            },
            output: { entryFileNames: "[name].js" },
          }
        : {},
    },
    test: { environment: "happy-dom", include: ["tests/**/*.test.ts"] },
  };
});
