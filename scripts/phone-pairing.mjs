import { randomInt, randomUUID } from 'node:crypto';

const roomLifetime = 5 * 60 * 1000;
const claimLifetime = 20 * 1000;
const attempts = 20;

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 65000) throw new Error('Pedido grande demais.');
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
          if (!isDescription(body.offer, 'offer')) return send(400, { error: 'Convite inválido.' });
          if (rooms.size >= 100) return send(503, { error: 'Servidor ocupado. Tente novamente.' });
          let code;
          do {
            code = String(randomInt(100000, 1000000));
          } while (rooms.has(code));
          const token = randomUUID();
          rooms.set(code, { offer: body.offer, token, expires: now + roomLifetime });
          return send(201, { code, token, expiresInMs: roomLifetime });
        }

        const room = rooms.get(body.code);
        if (!room)
          return send(404, { error: 'Código inexistente ou vencido. Confira o código mostrado no PC.' });

        if (route === '/join') {
          if (room.answer || room.claimExpires > now)
            return send(409, { error: 'Este código já está em uso.' });
          room.claim = randomUUID();
          room.claimExpires = now + claimLifetime;
          return send(200, { offer: room.offer, claim: room.claim });
        }
        if (route === '/answer') {
          if (room.claim !== body.claim || room.claimExpires < now || room.answer)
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
