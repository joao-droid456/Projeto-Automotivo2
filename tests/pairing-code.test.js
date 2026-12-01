import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePairingCode, decodePairingCode } from '../src/vr/PairingCode.js';

const sdp = 'v=0\r\ns=Oficina São Paulo\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n';

test('convite e resposta preservam o SDP e aceitam quebras de linha inseridas no código', () => {
  for (const type of ['offer', 'answer']) {
    const description = { type, sdp };
    const code = encodePairingCode(description);
    assert.deepEqual(decodePairingCode('  ' + code.slice(0, 30) + '\n' + code.slice(30), type), description);
    assert.deepEqual(decodePairingCode(JSON.stringify(description), type), description);
  }
});

test('pareamento explica campo vazio, código trocado e texto inválido', () => {
  assert.throws(() => decodePairingCode('', 'offer'), /Cole o convite/);
  assert.throws(
    () => decodePairingCode(encodePairingCode({ type: 'offer', sdp }), 'answer'),
    /resposta gerada/,
  );
  assert.throws(() => decodePairingCode('texto incompleto', 'offer'), /incompleto/);
});
