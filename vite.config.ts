import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@shared": resolve(import.meta.dirname, "shared"),
      exceljs: resolve(import.meta.dirname, "node_modules/exceljs/dist/exceljs.min.js"),
    },
  },
  optimizeDeps: {
    exclude: ["exceljs"],
  },
  test: {
    environment: "node",
    include: ["shared/**/*.test.ts", "src/**/*.test.ts", "functions/src/**/*.test.ts"],
  },
});
