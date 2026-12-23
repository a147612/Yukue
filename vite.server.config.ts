import { defineConfig } from 'vite';

// Bundles src/server into the one file that the Supabase Edge Function loads.
export default defineConfig({
  publicDir: false,
  ssr: { target: 'webworker', noExternal: true },
  build: {
    ssr: 'src/server/edge.ts',
    outDir: 'supabase/functions/yukue',
    emptyOutDir: false,
    target: 'es2023',
    minify: false,
    rolldownOptions: { output: { entryFileNames: 'bundle.js', format: 'es' } },
  },
});
