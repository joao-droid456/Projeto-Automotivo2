const keys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
const actions = new Set(['KeyE', 'KeyR']);
const inputRefreshMs = 300;
const inputExpiryMs = 1200;

async function makeCode(peer, description) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete') {
    await new Promise(resolve => {
      const done = () => {
        clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange', check);
        resolve();
      };
      const check = () => {
        if (peer.iceGatheringState === 'complete') done();
      };
      const timer = setTimeout(done, 5000);
      peer.addEventListener('icegatheringstatechange', check);
      check();
    });
  }
  return JSON.stringify(peer.localDescription);
}

function parseCode(text, type) {
  const code = JSON.parse(text);
  if (code?.type !== type || typeof code.sdp !== 'string' || code.sdp.length > 50000)
    throw new Error('Código de pareamento inválido.');
  return { type, sdp: code.sdp };
}

export function openPhoneLink({ canvas, input, onClose } = {}) {
  const host = Boolean(canvas);
  if (!globalThis.RTCPeerConnection || (host && !canvas.captureStream))
    throw new Error('Este navegador não oferece o espelhamento do jogo.');

  const abort = new AbortController();
  const { signal } = abort;
  const dialog = document.createElement('dialog');
  dialog.className = 'phone-link';
  dialog.innerHTML = `
    <h2>${host ? 'Compartilhar com o PC' : 'Conectar ao celular'}</h2>
    <p>${host ? 'Cole o convite gerado no PC e leve a resposta de volta.' : 'Envie o convite ao celular e cole a resposta recebida.'}</p>
    <label>Código recebido<textarea rows="3" maxlength="50000"></textarea></label>
    <label>Código para enviar<textarea rows="3" readonly></textarea></label>
    <p role="status"></p>
    <button type="button" data-connect>${host ? 'Gerar resposta' : 'Conectar'}</button>
    <button type="button" data-copy>Copiar código</button>
    <button type="button" data-close>Encerrar</button>
    ${host ? '' : '<video autoplay muted playsinline tabindex="0" aria-label="Cena do jogo. Use WASD para andar e clique para interagir."></video>'}
  `;
  const [received, outgoing] = dialog.querySelectorAll('textarea');
  const status = dialog.querySelector('[role="status"]');
  const connect = dialog.querySelector('[data-connect]');
  const video = dialog.querySelector('video');
  const peer = new globalThis.RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  const held = new Set();
  let stream;
  let channel;
  let closed = false;
  let inputTimer;

  function release() {
    clearTimeout(inputTimer);
    if (host) {
      for (const code of held) input.onKeyUp({ code });
      held.clear();
    } else if (held.size) {
      held.clear();
      publishKeys();
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    release();
    abort.abort();
    channel?.close();
    peer.close();
    for (const track of stream?.getTracks() ?? []) track.stop();
    dialog.close();
    dialog.remove();
    onClose?.();
  }

  function send(type, code) {
    if (channel?.readyState === 'open') channel.send(JSON.stringify({ type, code }));
  }

  function publishKeys() {
    send('keys', [...held]);
    clearTimeout(inputTimer);
    if (held.size) inputTimer = setTimeout(publishKeys, inputRefreshMs);
  }

  function updateRemoteKeys(codes) {
    if (!Array.isArray(codes) || codes.length > keys.size || codes.some(code => !keys.has(code))) return;
    const next = new Set(codes);
    for (const code of held) if (!next.has(code)) input.onKeyUp({ code });
    for (const code of next) if (!held.has(code)) input.onKeyDown({ code });
    held.clear();
    for (const code of next) held.add(code);
    clearTimeout(inputTimer);
    if (held.size) inputTimer = setTimeout(release, inputExpiryMs);
  }

  function bindChannel(next) {
    channel = next;
    channel.addEventListener(
      'open',
      () => {
        if (host) dialog.close();
        else {
          dialog.classList.add('phone-link-playing');
          video.focus();
        }
      },
      { signal },
    );
    channel.addEventListener('close', close, { signal });
    if (!host) return;
    channel.addEventListener(
      'message',
      event => {
        if (closed || !input.active || typeof event.data !== 'string' || event.data.length > 128) return;
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        const { type, code } = message ?? {};
        if (type === 'keys') updateRemoteKeys(code);
        else if (type === 'action' && actions.has(code)) input.onKeyDown({ code });
      },
      { signal },
    );
  }

  async function work(task) {
    connect.disabled = true;
    status.textContent = 'Preparando conexão…';
    try {
      await task();
      if (!closed) status.textContent = 'Aguardando o outro aparelho.';
    } catch (error) {
      if (!closed) status.textContent = error.message || 'Falha ao conectar.';
    } finally {
      if (!closed) connect.disabled = false;
    }
  }

  dialog.querySelector('[data-close]').addEventListener('click', close, { signal });
  dialog.querySelector('[data-copy]').addEventListener(
    'click',
    async () => {
      if (!outgoing.value) return;
      try {
        await navigator.clipboard.writeText(outgoing.value);
        status.textContent = 'Código copiado.';
      } catch {
        outgoing.select();
        status.textContent = 'Copie o texto selecionado.';
      }
    },
    { signal },
  );
  dialog.addEventListener(
    'cancel',
    event => {
      event.preventDefault();
      close();
    },
    { signal },
  );
  peer.addEventListener(
    'connectionstatechange',
    () => {
      if (['failed', 'closed', 'disconnected'].includes(peer.connectionState)) close();
    },
    { signal },
  );
  document.body.append(dialog);
  dialog.showModal();
  if (host) {
    peer.addEventListener('datachannel', event => bindChannel(event.channel), { signal });
    connect.addEventListener(
      'click',
      () =>
        work(async () => {
          const offer = parseCode(received.value, 'offer');
          if (peer.signalingState !== 'stable' || stream)
            throw new Error('Encerre a sessão para trocar de convite.');
          await peer.setRemoteDescription(offer);
          stream = canvas.captureStream(24);
          for (const track of stream.getVideoTracks()) peer.addTrack(track, stream);
          outgoing.value = await makeCode(peer, await peer.createAnswer());
        }),
      { signal },
    );
  } else {
    bindChannel(peer.createDataChannel('game-input'));
    peer.addTransceiver('video', { direction: 'recvonly' });
    peer.addEventListener(
      'track',
      event => {
        video.srcObject = event.streams[0];
      },
      { signal },
    );
    work(async () => {
      outgoing.value = await makeCode(peer, await peer.createOffer());
    });
    connect.addEventListener(
      'click',
      () => work(() => peer.setRemoteDescription(parseCode(received.value, 'answer'))),
      { signal },
    );
    video.addEventListener(
      'pointerdown',
      event => {
        if (event.button === 0 && event.isPrimary !== false) send('action', 'KeyE');
      },
      { signal },
    );
    video.addEventListener(
      'keydown',
      event => {
        if (!keys.has(event.code) && !actions.has(event.code)) return;
        event.preventDefault();
        if (event.repeat) return;
        if (keys.has(event.code)) {
          held.add(event.code);
          publishKeys();
        } else send('action', event.code);
      },
      { signal },
    );
    video.addEventListener(
      'keyup',
      event => {
        if (held.delete(event.code)) publishKeys();
      },
      { signal },
    );
    video.addEventListener('blur', release, { signal });
    window.addEventListener('blur', release, { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) release();
      },
      { signal },
    );
  }
  window.addEventListener('pagehide', close, { signal });
  return close;
}
