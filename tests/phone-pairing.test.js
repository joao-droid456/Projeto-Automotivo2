import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { phonePairing } from '../scripts/phone-pairing.mjs';
import { openPhoneLink } from '../src/vr/PhoneLink.js';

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

test('o servidor aceita somente sinalização WebRTC', async () => {
  const { post } = createPairingClient();
  assert.equal((await post('/create', { relay: true })).status, 400);
  const offer = { type: 'offer', sdp: 'v=0\r\n' };
  const {
    body: { code, token },
  } = await post('/create', { offer });
  const {
    body: { claim },
  } = await post('/join', { code });
  assert.equal(
    (await post('/relay-phone', { code, claim, frame: 'data:image/jpeg;base64,/9j/2Q==' })).status,
    404,
  );
  assert.equal((await post('/relay-pc', { code, token, keys: ['KeyW'] })).status, 404);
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
  assert.deepEqual((await post('/ice', { ...pc, complete: true })).body, {
    candidates: [],
    complete: false,
  });
  const late = { candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host', sdpMid: '0' };
  const phone = { code, claim, cursor: 0, candidates: [late], complete: true };
  assert.deepEqual((await post('/ice', phone)).body, { candidates: [], complete: true });
  await post('/ice', phone);
  assert.deepEqual((await post('/ice', pc)).body, { candidates: [late], complete: true });
  assert.deepEqual((await post('/ice', { ...pc, cursor: 1 })).body, { candidates: [], complete: true });
});

test('o PC envia a oferta com os candidatos ICE e espera o vídeo tocar', { timeout: 2000 }, async t => {
  class ClassList extends Set {
    contains(value) {
      return this.has(value);
    }

    remove(...values) {
      for (const value of values) this.delete(value);
    }
  }

  class Element extends EventTarget {
    classList = new ClassList();
    children = new Map();
    collections = new Map();

    querySelector(selector) {
      if (!this.children.has(selector)) this.children.set(selector, new Element());
      return this.children.get(selector);
    }

    querySelectorAll(selector) {
      return this.collections.get(selector) ?? [];
    }

    setAttribute() {}
    showModal() {}
    close() {}
    remove() {}
    focus() {}
    setPointerCapture() {}
  }

  const dialog = new Element();
  const stage = dialog.querySelector('.phone-link-stage');
  const interact = Object.assign(new Element(), { dataset: { action: 'KeyE' } });
  const recenter = Object.assign(new Element(), { dataset: { action: 'KeyR' } });
  const forward = Object.assign(new Element(), { dataset: { move: 'KeyW' } });
  stage.collections.set('[data-action]', [interact, recenter]);
  stage.collections.set('[data-move]', [forward]);
  const window = Object.assign(new EventTarget(), {
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  });
  const document = Object.assign(new EventTarget(), {
    createElement: () => dialog,
    body: { append() {} },
  });
  const channel = new EventTarget();
  const sentCommands = [];
  channel.send = command => sentCommands.push(JSON.parse(command));
  channel.close = () => {};
  let startGathering;
  let acceptAnswer;
  const gathering = new Promise(resolve => (startGathering = resolve));
  const answered = new Promise(resolve => (acceptAnswer = resolve));
  const offer = { type: 'offer', sdp: 'v=0\r\n' };
  const answer = { ...offer, type: 'answer' };
  const offerWithCandidates = {
    ...offer,
    sdp: offer.sdp + 'a=candidate:1 1 udp 1 192.0.2.1 5000 typ host\r\n',
  };
  const video = dialog.querySelector('video');
  let visibleOnPlay;
  video.play = async () => {
    visibleOnPlay = dialog.classList.contains('phone-link-receiving');
  };
  const RTCPeerConnection = class extends EventTarget {
    createDataChannel = () => channel;
    createOffer = async () => offer;
    addTransceiver() {}
    close() {}
    async setLocalDescription() {
      this.localDescription = { toJSON: () => offer };
      this.iceGatheringState = 'gathering';
      startGathering(this);
    }
    async setRemoteDescription() {
      this.dispatchEvent(Object.assign(new globalThis.Event('track'), { streams: [{}] }));
      this.connectionState = 'connected';
      channel.readyState = 'open';
      channel.dispatchEvent(new globalThis.Event('open'));
      acceptAnswer();
    }
  };

  const globals = { window, document, RTCPeerConnection };
  const originals = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  let close;
  t.after(() => {
    close?.();
    for (const name of Object.keys(globals)) {
      if (originals[name]) Object.defineProperty(globalThis, name, originals[name]);
      else delete globalThis[name];
    }
  });

  const responses = {
    create: { code: '123456', token: 'pc' },
    status: { answer },
    cancel: {},
  };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const route = url.split('/').at(-1);
    requests.push({ route, body: JSON.parse(options.body) });
    return Response.json(responses[route]);
  });
  close = openPhoneLink();
  const peer = await gathering;
  await setImmediate();
  assert.deepEqual(requests, []);

  peer.localDescription = { toJSON: () => offerWithCandidates };
  peer.iceGatheringState = 'complete';
  peer.dispatchEvent(new globalThis.Event('icegatheringstatechange'));
  await answered;
  assert.deepEqual(requests[0], { route: 'create', body: { offer: offerWithCandidates } });
  assert.equal(visibleOnPlay, true);
  assert.equal(dialog.classList.has('phone-link-playing'), false);

  video.dispatchEvent(new globalThis.Event('playing'));
  assert.equal(dialog.classList.has('phone-link-playing'), true);
  assert.equal(dialog.classList.has('phone-link-receiving'), false);

  interact.dispatchEvent(new globalThis.Event('click'));
  recenter.dispatchEvent(new globalThis.Event('click'));
  for (const event of ['pointerdown', 'pointerup']) {
    forward.dispatchEvent(Object.assign(new globalThis.Event(event), { button: 0, pointerId: 1 }));
  }
  assert.deepEqual(sentCommands, [
    { type: 'action', code: 'KeyE' },
    { type: 'action', code: 'KeyR' },
    { type: 'keys', code: ['KeyW'] },
    { type: 'keys', code: [] },
  ]);
});
