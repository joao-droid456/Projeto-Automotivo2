
import { phonePairing } from './scripts/phone-pairing.mjs';

export default {
  base: '/Projeto-Automotivo2/',

  plugins: [phonePairing()],

  // O Vite 8.3.5 tenta consultar unidades de rede ao resolver caminhos reais no Windows.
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
