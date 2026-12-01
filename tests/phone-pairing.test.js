import test from 'node:test';
import assert from 'node:assert/strict';
import { phonePairing } from '../scripts/phone-pairing.mjs';

function createPairingClient() {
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
  return { post };
}

test('o código curto vincula uma resposta a um PC e um celular autorizados', async () => {
  const { post } = createPairingClient();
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

test('a transmissão via servidor exige as credenciais da sessão em cada lado', async () => {
  const { post } = createPairingClient();
  const { body: room } = await post('/create', { relay: true });
  const { code, token } = room;
  assert.equal((await post('/relay-pc', { code, token })).status, 409);
  const { body: joined } = await post('/join', { code });
  const { claim } = joined;
  assert.equal(joined.relay, true);
  assert.equal((await post('/join', { code })).status, 409);
  const frame = 'data:image/jpeg;base64,/9j/2Q==';
  assert.equal((await post('/relay-phone', { code, frame })).status, 403);
  assert.equal((await post('/relay-pc', { code, keys: ['KeyW'] })).status, 403);
  await post('/relay-pc', { code, token, keys: ['KeyW'], actions: ['KeyE'] });
  assert.deepEqual((await post('/relay-phone', { code, claim, frame })).body, {
    keys: ['KeyW'],
    actions: ['KeyE'],
  });
  assert.deepEqual((await post('/relay-pc', { code, token })).body, { frame });
  assert.deepEqual((await post('/relay-phone', { code, claim })).body.actions, []);
  await post('/cancel', { code, token });
  assert.equal((await post('/relay-pc', { code, token })).status, 404);
});

test('encaminha candidatos que chegam depois da resposta, com autenticação e cursor', async () => {
  const { post } = createPairingClient();
  const offer = { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' };
  const answer = { ...offer, type: 'answer' };
  const {
    body: { code, token },
  } = await post('/create', { offer });
  assert.equal((await post('/answer', { code, answer })).status, 409);
  const {
    body: { claim },
  } = await post('/join', { code });
  const pc = { code, token, cursor: 0, candidates: [] };
  assert.equal((await post('/ice', pc)).status, 409);
  await post('/answer', { code, claim, answer });
  assert.equal((await post('/ice', { ...pc, token: 'inválido' })).status, 403);
  assert.deepEqual((await post('/ice', pc)).body.candidates, []);
  const late = { candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host', sdpMid: '0' };
  const phone = { code, claim, cursor: 0, candidates: [late] };
  assert.equal((await post('/ice', phone)).status, 200);
  await post('/ice', phone);
  assert.deepEqual((await post('/ice', pc)).body.candidates, [late]);
  assert.deepEqual((await post('/ice', { ...pc, cursor: 1 })).body.candidates, []);
});
