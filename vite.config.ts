import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import electronMcp from "vite-plugin-electron";
import fs from "node:fs";
import path from "node:path";

function cleanDistElectronOnce(): Plugin {
  let cleaned = false;
  return {
    name: "clean-dist-electron-once",
    apply: "build",
    buildStart() {
      if (cleaned) return;
      cleaned = true;
      fs.rmSync(path.resolve(__dirname, "dist-electron"), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) return "react";
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  plugins: [
    cleanDistElectronOnce(),
    react(),
    electron({
      main: {
        entry: "electron/main.ts",
        vite: {
          build: {
            rollupOptions: {
              external: ["node:sqlite", "playwright", "playwright-core"],
            },
          },
        },
      },
      preload: {
        input: "electron/preload.ts",
      },
    }),
    // An unpacked, self-contained entry lets Node workers start in the
    // installed app without importing Electron or resolving paths in ASAR.
    electronMcp({
      entry: "electron/desk-jobs.ts",
      onstart() {},
      vite: {
        build: {
          rollupOptions: {
            output: { entryFileNames: "desk-jobs.mjs", format: "es", inlineDynamicImports: true },
          },
        },
      },
    }),
    electronMcp({
      entry: "electron/meter-job.ts",
      onstart() {},
      vite: {
        build: {
          rollupOptions: {
            // Node 22 needs an explicit external for the SQLite builtin.
            external: ["node:sqlite"],
            output: { entryFileNames: "meter-job.mjs", format: "es", inlineDynamicImports: true },
          },
        },
      },
    }),
    // Own build so Grok can spawn one file. Sharing main's Rollup graph
    // emitted a hashed chunk and a stub that died on initialize.
    electronMcp({
      entry: ["electron/workhorse-mcp.ts", "electron/grok-bot-shim-host.ts"],
      onstart() {},
      vite: {
        build: {
          rollupOptions: {
            external: ["playwright", "playwright-core"],
          },
        },
      },
    }),
  ],
});
