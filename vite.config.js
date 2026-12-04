
import { phonePairing } from './scripts/phone-pairing.mjs';

export default {
  base: '/Projeto-Automotivo2/',

  plugins: [
    phonePairing(),
    {
      name: 'oficina-build-info',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({
            commit: process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || null,
            builtAt: new Date().toISOString(),
            features: ['phone-vr-entry', 'mobile-vr-optics-v2', 'vr-lens-alignment'],
          }),
        });
      },
    },
  ],

  // Mantém a resolução do projeto local independente de consultas às unidades de rede no Windows.
  resolve: { preserveSymlinks: process.platform === 'win32' },

  server: {
    watch: {
      ignored: ['**/.browser-*/**', '**/.npm-cache/**'],
    },
  },

  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        comparacao: 'comparacao.html',
      },
      output: {
        manualChunks(id) {
          const path = id.replaceAll('\\', '/');

          if (
            path.includes('node_modules/three/src/') ||
            path.includes('node_modules/three/build/')
          ) {
            return 'three';
          }
        },
      },
    },
    chunkSizeWarningLimit: 650,
  },
};
