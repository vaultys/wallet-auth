import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // Bundle the QR scanner's fallback decoder with the page for offline use.
    rolldownOptions: { output: { codeSplitting: false } },
    chunkSizeWarningLimit: 1200,
  },
});
