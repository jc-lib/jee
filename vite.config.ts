import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Supports both root deployment (Cloudflare Pages) and /jee/ subpath (jc-lib.github.io/jee)
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'lucide-react'],
          math: ['katex'],
          docs: ['jspdf', 'jszip', 'papaparse', 'pdfjs-dist'],
        },
      },
    },
  },
});
