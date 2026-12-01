import test from 'node:test';
import assert from 'node:assert/strict';
import { phonePairing } from '../scripts/phone-pairing.mjs';

test('o código curto vincula uma resposta a um PC e um celular autorizados', async () => {
  let middleware;
  phonePairing().configurePreviewServer({ middlewares: { use: (_, handle) => (middleware = handle) } });
  const post = async (url, body) => {
    let result;
    const request = {
      url,
      method: 'POST',
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() {
        yield JSON.stringify(body);
      },
    };
    const response = {
      writeHead(status) {
        result = { status };
      },
      end(data) {
        result.body = JSON.parse(data);
      },
    };
    await middleware(request, response);
    return result;
  };
  const offer = { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' };
  const answer = { ...offer, type: 'answer' };
  const missing = await post('/join', { code: '000000' });
  assert.equal(missing.status, 404);
  const room = await post('/create', { offer });
  assert.equal(room.status, 201);
  const { code, token, expiresInMs } = room.body;
  assert.equal(expiresInMs, 5 * 60 * 1000);
  assert.match(code, /^\d{6}$/);
  assert.equal((await post('/status', { code })).status, 403);
  const joined = await post('/join', { code });
  assert.deepEqual(joined.body.offer, offer);
  assert.equal((await post('/join', { code })).status, 409);
  assert.equal((await post('/answer', { code, answer })).status, 409);
  assert.equal((await post('/answer', { code, claim: joined.body.claim, answer })).status, 200);
  assert.deepEqual((await post('/status', { code, token })).body, { answer });
  assert.equal((await post('/cancel', { code, token })).status, 200);
  assert.equal((await post('/status', { code, token })).status, 404);
});
