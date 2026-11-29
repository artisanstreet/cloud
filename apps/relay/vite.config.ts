import { defineConfig } from "vite-plus";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({ mode }) => ({
  plugins: mode === "test" ? [] : [cloudflare()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
}));
