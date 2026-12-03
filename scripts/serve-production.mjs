import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import viteConfig from '../vite.config.js';
import { phonePairing } from './phone-pairing.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export async function createProductionServer(directory = resolve(projectRoot, 'dist')) {
  const root = await realpath(directory);
  await stat(resolve(root, 'index.html'));
  let pairing;
  // Reuse the same signaling handler and room lifecycle as the preview server.
  phonePairing().configurePreviewServer({
    middlewares: { use: (_path, handler) => (pairing = handler) },
  });

  return createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (pathname.startsWith('/__oficina_pairing/')) {
        request.url = pathname.slice('/__oficina_pairing'.length);
        await pairing(request, response);
        return;
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      if (pathname === '/__oficina_status') {
        response.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        response.end(
          request.method === 'HEAD'
            ? undefined
            : JSON.stringify({
                pairing: true,
                commit: process.env.RENDER_GIT_COMMIT || null,
              }),
        );
        return;
      }
      if (pathname === '/' || pathname === viteConfig.base.slice(0, -1)) {
        response.writeHead(302, { Location: viteConfig.base }).end();
        return;
      }
      if (!pathname.startsWith(viteConfig.base)) {
        response.writeHead(404).end();
        return;
      }
      const relativePath = decodeURIComponent(pathname.slice(viteConfig.base.length)) || 'index.html';
      const filename = await realpath(resolve(root, relativePath));
      if (!filename.startsWith(root + sep) || !(await stat(filename)).isFile()) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(filename)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        ...(extname(filename) === '.html' ? { 'Cache-Control': 'no-cache' } : {}),
      });
      if (request.method === 'HEAD') response.end();
      else await pipeline(createReadStream(filename), response);
    } catch (error) {
      if (response.headersSent) response.destroy();
      else response.writeHead(error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 404 : 400).end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = await createProductionServer();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Oficina e pareamento disponíveis na porta ${port}${viteConfig.base}`);
  });
}
