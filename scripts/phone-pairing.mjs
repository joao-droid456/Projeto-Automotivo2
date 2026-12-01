import { randomInt, randomUUID } from 'node:crypto';

const roomLifetime = 5 * 60 * 1000;
const claimLifetime = 20 * 1000;
const attempts = 20;

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 100000) throw new Error('Pedido grande demais.');
  }
  return JSON.parse(body);
}

function isDescription(description, type) {
  return (
    description?.type === type &&
    typeof description.sdp === 'string' &&
    description.sdp.length <= 50000 &&
    /^v=0\r?\n/.test(description.sdp)
  );
}

function isIceCandidate(value) {
  return (
    typeof value?.candidate === 'string' &&
    value.candidate.startsWith('candidate:') &&
    value.candidate.length <= 1024 &&
    (value.sdpMid == null || (typeof value.sdpMid === 'string' && value.sdpMid.length <= 64)) &&
    (value.sdpMLineIndex == null ||
      (Number.isInteger(value.sdpMLineIndex) && value.sdpMLineIndex >= 0 && value.sdpMLineIndex <= 32))
  );
}

export function phonePairing() {
  const rooms = new Map();
  const limits = new Map();

  function mount(server) {
    server.middlewares.use('/__oficina_pairing', async (request, response) => {
      const send = (status, data) => {
        response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        response.end(JSON.stringify(data));
      };
      if (request.method !== 'POST') return send(405, { error: 'Método inválido.' });

      const now = Date.now();
      for (const [code, room] of rooms) if (room.expires < now) rooms.delete(code);
      for (const [ip, limit] of limits) if (limit.expires < now) limits.delete(ip);
      const route = request.url;
      if (route === '/create' || route === '/join') {
        const ip = request.headers['cf-connecting-ip'] || request.socket.remoteAddress;
        const limit = limits.get(ip) ?? { count: 0, expires: now + 60000 };
        limits.set(ip, limit);
        if (++limit.count > attempts) return send(429, { error: 'Muitas tentativas. Aguarde um minuto.' });
      }

      try {
        const body = await readBody(request);
        if (route === '/create') {
          if (body.relay !== true && !isDescription(body.offer, 'offer'))
            return send(400, { error: 'Convite inválido.' });
          if (rooms.size >= 100) return send(503, { error: 'Servidor ocupado. Tente novamente.' });
          let code;
          do {
            code = String(randomInt(100000, 1000000));
          } while (rooms.has(code));
          const token = randomUUID();
          rooms.set(code, {
            offer: body.offer,
            ice: { pc: [], phone: [] },
            token,
            expires: now + roomLifetime,
            relay: body.relay === true ? { keys: [], actions: [] } : null,
          });
          return send(201, { code, token, expiresInMs: roomLifetime });
        }

        const room = rooms.get(body.code);
        if (!room)
          return send(404, { error: 'Código inexistente ou vencido. Confira o código mostrado no PC.' });

        if (route === '/join') {
          if (room.answer || room.claimExpires > now)
            return send(409, { error: 'Este código já está em uso.' });
          if (room.relay && room.claim) return send(409, { error: 'Este código já está em uso.' });
          room.claim = randomUUID();
          room.ice.phone.length = 0;
          room.claimExpires = now + claimLifetime;
          if (room.relay) {
            room.expires = now + 30 * 60 * 1000;
            return send(200, { relay: true, claim: room.claim });
          }
          return send(200, { offer: room.offer, claim: room.claim });
        }
        if (route === '/relay-phone' || route === '/relay-pc') {
          if (!room.relay || !room.claim) return send(409, { error: 'Aguardando o celular.' });
          const relay = room.relay;
          if (route === '/relay-phone') {
            if (body.claim !== room.claim) return send(403, { error: 'Sessão inválida.' });
            if (
              typeof body.frame === 'string' &&
              /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.frame)
            ) {
              relay.frame = body.frame;
              relay.updated = now;
            }
            return send(200, {
              keys: relay.inputExpires > now ? relay.keys : [],
              actions: relay.actions.splice(0),
            });
          }
          if (body.token !== room.token) return send(403, { error: 'Sessão inválida.' });
          if (Array.isArray(body.keys) && body.keys.length <= 8) {
            relay.keys = body.keys.filter(code =>
              ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
                code,
              ),
            );
            relay.inputExpires = now + 1000;
          }
          if (Array.isArray(body.actions) && body.actions.length <= 8) {
            relay.actions.push(...body.actions.filter(code => code === 'KeyE' || code === 'KeyR'));
            relay.actions = relay.actions.slice(-8);
          }
          return send(200, { frame: relay.updated > now - 3000 ? relay.frame : undefined });
        }

        if (route === '/ice') {
          if (room.relay || !room.answer) return send(409, { error: 'Aguardando a resposta do celular.' });
          const pc = room.token === body.token;
          if (!pc && room.claim !== body.claim) return send(403, { error: 'Sessão inválida.' });
          const local = pc ? room.ice.pc : room.ice.phone;
          const remote = pc ? room.ice.phone : room.ice.pc;
          if (
            !Number.isInteger(body.cursor) ||
            body.cursor < 0 ||
            !Array.isArray(body.candidates) ||
            body.candidates.length > 48 ||
            !body.candidates.every(isIceCandidate)
          )
            return send(400, { error: 'Endereços de conexão inválidos.' });
          for (const candidate of body.candidates) {
            if (local.length >= 48) break;
            if (
              !local.some(item => item.candidate === candidate.candidate && item.sdpMid === candidate.sdpMid)
            )
              local.push(candidate);
          }
          return send(200, { candidates: remote.slice(body.cursor) });
        }

        if (route === '/answer') {
          if (
            room.relay ||
            !room.claim ||
            room.claim !== body.claim ||
            room.claimExpires < now ||
            room.answer
          )
            return send(409, { error: 'O pareamento expirou. Tente novamente com um novo código.' });
          if (!isDescription(body.answer, 'answer')) return send(400, { error: 'Resposta inválida.' });
          room.answer = body.answer;
          return send(200, {});
        }
        if (room.token !== body.token) return send(403, { error: 'Sessão inválida.' });
        if (route === '/cancel') {
          rooms.delete(body.code);
          return send(200, {});
        }
        if (route === '/status') return send(200, { answer: room.answer });
        return send(404, { error: 'Operação indisponível.' });
      } catch {
        if (!response.headersSent && !response.destroyed) send(400, { error: 'Pedido inválido.' });
      }
    });
  }

  return { name: 'oficina-phone-pairing', configureServer: mount, configurePreviewServer: mount };
}
