import vue from '@vitejs/plugin-vue';
import { defaultClientConditions, defineConfig } from 'vite';
import vuetify from 'vite-plugin-vuetify';

const backendUrl = process.env.BACKEND_URL ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [vue(), vuetify({ autoImport: true })],
  // Use the TypeScript sources of @certdeck/shared directly; no shared build needed in dev.
  resolve: { conditions: ['@certdeck/source', ...defaultClientConditions] },
  server: {
    port: 5173,
    proxy: { '/api': { target: backendUrl, changeOrigin: false } },
  },
  // Pre-bundle lazily loaded Monaco modules and the Vuetify overlay stack (see capi-navigator).
  optimizeDeps: {
    include: [
      'monaco-editor/editor/editor.api',
      'monaco-editor/languages/definitions/yaml/register',
      'monaco-editor/features/codicon/register',
      'vuetify/components/VOverlay',
      'vuetify/components/VDialog',
      'vuetify/components/VMenu',
      'vuetify/components/VSelect',
      'vuetify/components/VTooltip',
    ],
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4096 },
});
