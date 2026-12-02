
import { phonePairing } from './scripts/phone-pairing.mjs';

export default {
  base: '/Projeto-Automotivo2/',

  plugins: [phonePairing()],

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
