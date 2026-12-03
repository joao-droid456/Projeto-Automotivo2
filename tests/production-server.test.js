import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProductionServer } from '../scripts/serve-production.mjs';

test('Publicação serve o jogo e completa a sinalização no mesmo servidor', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'oficina-production-'));
  const dist = join(directory, 'dist');
  await mkdir(dist);
  await writeFile(join(dist, 'index.html'), '<html>Oficina</html>');
  await writeFile(join(dist, 'game.js'), 'export const ready = true;');
  await writeFile(join(directory, 'private.txt'), 'private');
  const server = await createProductionServer(dist);
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const home = await fetch(base);
    assert.equal(home.headers.get('cache-control'), 'no-cache');
    assert.equal(home.url, `${base}/Projeto-Automotivo2/`);
    assert.equal(await home.text(), '<html>Oficina</html>');
    const script = await fetch(`${base}/Projeto-Automotivo2/game.js`);
    assert.match(script.headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${base}/package.json`)).status, 404);
    assert.equal((await fetch(`${base}/Projeto-Automotivo2/..%2fprivate.txt`)).status, 404);
    assert.equal((await fetch(`${base}/__oficina_pairing/create`)).status, 405);
    const status = await fetch(`${base}/__oficina_status`);
    assert.equal(status.status, 200);
    assert.equal(status.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await status.json(), {
      pairing: true,
      commit: process.env.RENDER_GIT_COMMIT || null,
    });
    const statusHead = await fetch(`${base}/__oficina_status`, { method: 'HEAD' });
    assert.equal(statusHead.status, 200);
    assert.equal(await statusHead.text(), '');
    async function post(route, body) {
      const response = await fetch(`${base}/__oficina_pairing/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.ok(response.ok, `${route}: ${response.status}`);
      return response.json();
    }
    const offer = { type: 'offer', sdp: 'v=0\r\n' };
    const answer = { type: 'answer', sdp: 'v=0\r\n' };
    const room = await post('create', { offer });
    const joined = await post('join', { code: room.code });
    assert.deepEqual(joined.offer, offer);
    await post('answer', { code: room.code, claim: joined.claim, answer });
    assert.deepEqual((await post('status', room)).answer, answer);
    assert.deepEqual(await post('ice', { ...room, cursor: 0, candidates: [], complete: true }), {
      candidates: [],
      complete: false,
    });
    await post('cancel', room);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
