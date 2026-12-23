import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
          codemirror: [
            "codemirror",
            "@codemirror/lang-cpp",
            "@codemirror/state",
            "@codemirror/view",
            "@codemirror/theme-one-dark",
            "@codemirror/search",
            "@codemirror/language",
            "@codemirror/autocomplete",
            "@codemirror/lint",
          ],
          "circuit-lab": [
            "./src/lab_parts.ts",
            "./src/lab_sim.ts",
            "./src/workbench.ts",
            "./src/part_visuals.ts",
          ],
          "workstation-hardware": [
            "./src/pinout_intel.ts",
            "./src/pinout.ts",
            "./src/components.ts",
            "./src/composer.ts",
            "./src/parts_calc.ts",
          ],
          "workstation-dev": [
            "./src/lib_intel.ts",
            "./src/lib_manager.ts",
            "./src/ai_intel.ts",
            "./src/ai_panel.ts",
          ],
        },
      },
    },
  },
});
