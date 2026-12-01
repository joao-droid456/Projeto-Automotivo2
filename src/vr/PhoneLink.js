const keys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
const actions = new Set(['KeyE', 'KeyR']);
const inputRefreshMs = 300;
const inputExpiryMs = 1200;

async function pairing(route, body, signal) {
  const response = await fetch(`/__oficina_pairing/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'O servidor de pareamento está indisponível.');
    error.retryable = response.status >= 500;
    throw error;
  }
  return data;
}

async function prepareDescription(peer, description) {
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
      const timer = setTimeout(done, 8000);
      peer.addEventListener('icegatheringstatechange', check);
      check();
    });
  }
  return peer.localDescription.toJSON();
}

export function openPhoneLink({ canvas, input, onClose, onRenew } = {}) {
  const host = Boolean(canvas);
  if (!globalThis.RTCPeerConnection || (host && !canvas.captureStream))
    throw new Error('Este navegador não oferece o espelhamento do jogo.');

  const abort = new AbortController();
  const { signal } = abort;
  const dialog = document.createElement('dialog');
  dialog.className = 'phone-link';
  dialog.innerHTML = `
    <header class="phone-link-header">
      <h2 id="phone-link-title">${host ? 'Compartilhar a oficina' : 'Ver a oficina do celular'}</h2>
      <button type="button" data-close aria-label="Encerrar conexão">Fechar</button>
    </header>
    <section class="phone-link-pairing">
      <p>${host ? 'Digite o código mostrado no computador para compartilhar a oficina.' : 'No celular, abra o modo celular e toque em ↗. Depois digite este código.'}</p>
      ${
        host
          ? '<form data-pair-form><label for="pairing-code">Código do PC</label><input id="pairing-code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required><button type="submit" data-connect>Conectar</button></form>'
          : '<output class="phone-link-code" aria-label="Código para digitar no celular">••••••</output>'
      }
      ${
        host
          ? ''
          : `
        <div class="phone-link-renew">
          <span data-expiration hidden>Expira em <strong role="timer">05:00</strong></span>
          <button type="button" data-renew>Gerar novo código</button>
        </div>`
      }
      <p role="status"></p>
    </section>
    ${
      host
        ? ''
        : `<section class="phone-link-stage" aria-label="Visualização e controles da oficina">
          <video autoplay muted playsinline tabindex="0" aria-label="Cena do jogo. Use WASD para andar e clique para interagir."></video>
          <div class="phone-link-toolbar">
            <div role="group" aria-label="Movimento">
              <button type="button" data-move="KeyW" aria-label="Avançar">↑</button>
              <button type="button" data-move="KeyA" aria-label="Esquerda">←</button>
              <button type="button" data-move="KeyS" aria-label="Recuar">↓</button>
              <button type="button" data-move="KeyD" aria-label="Direita">→</button>
            </div>
            <div role="group" aria-label="Ações">
              <button type="button" data-action="KeyE">Interagir</button>
              <button type="button" data-action="KeyR">Centralizar</button>
              <button type="button" data-expand aria-pressed="false">Expandir vídeo</button>
            </div>
          </div>
        </section>`
    }
  `;
  dialog.setAttribute('aria-labelledby', 'phone-link-title');
  const status = dialog.querySelector('[role="status"]');
  const form = dialog.querySelector('form');
  const codeInput = dialog.querySelector('input');
  const connect = dialog.querySelector('[data-connect]');
  const video = dialog.querySelector('video');
  const expiration = dialog.querySelector('[data-expiration]');
  const clock = expiration?.querySelector('[role="timer"]');
  const peer = new globalThis.RTCPeerConnection({
    iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
  });
  const held = new Set();
  const pointerKeys = new Map();
  let stream;
  let channel;
  let closed = false;
  let inputTimer;
  let pollTimer;
  let countdown;
  let codeExpired = false;
  let connectionTimer;
  let pollFailures = 0;
  let connectionFailed = false;
  let room;

  function release() {
    clearTimeout(inputTimer);
    if (host) {
      for (const code of held) input.onKeyUp({ code });
      held.clear();
    } else if (held.size || pointerKeys.size) {
      held.clear();
      pointerKeys.clear();
      publishKeys();
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    release();
    abort.abort();
    clearTimeout(pollTimer);
    window.clearInterval(countdown);
    clearTimeout(connectionTimer);
    if (room) pairing('cancel', room).catch(() => {});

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
    const pressed = new Set([...held, ...pointerKeys.values()]);
    send('keys', [...pressed]);
    clearTimeout(inputTimer);
    if (pressed.size) inputTimer = setTimeout(publishKeys, inputRefreshMs);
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
        clearTimeout(connectionTimer);
        if (host) dialog.close();
        else {
          dialog.classList.add('phone-link-playing');
          video.focus();
        }
      },
      { signal },
    );
    channel.addEventListener('close', showVideoFailure, { signal });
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

  function showVideoFailure() {
    if (closed || connectionFailed) return;
    connectionFailed = true;
    clearTimeout(connectionTimer);
    release();
    peer.close();
    for (const track of stream?.getTracks() ?? []) track.stop();
    dialog.classList.remove('phone-link-playing', 'phone-link-expanded');
    if (!dialog.open) dialog.showModal();
    showError(
      new Error(
        'O vídeo não conseguiu conectar ou a conexão caiu. Use a mesma rede Wi-Fi nos dois aparelhos e gere um novo código.',
      ),
    );
  }

  function watchVideoConnection() {
    clearTimeout(connectionTimer);
    connectionTimer = setTimeout(showVideoFailure, 25000);
  }

  function showError(error) {
    if (closed) return;
    status.classList.add('phone-link-error');
    status.textContent =
      error.name === 'Error'
        ? error.message
        : 'O navegador recusou a conexão. Feche a janela e gere um novo código no computador.';
  }

  function startCountdown() {
    const deadline = performance.now() + (room.expiresInMs ?? 300000);
    expiration.hidden = false;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      const minutes = String(Math.floor(remaining / 60)).padStart(2, '0');
      const seconds = String(remaining % 60).padStart(2, '0');
      clock.textContent = `${minutes}:${seconds}`;
      if (remaining) return;
      codeExpired = true;
      window.clearInterval(countdown);
      clearTimeout(pollTimer);
      showError(new Error('O código expirou. Clique em Gerar novo código para tentar novamente.'));
    };
    countdown = window.setInterval(tick, 250);
    tick();
  }

  async function pollAnswer() {
    if (closed || codeExpired) return;
    try {
      const { answer } = await pairing('status', room, signal);
      if (closed || codeExpired) return;
      pollFailures = 0;
      if (answer) {
        window.clearInterval(countdown);
        expiration.hidden = true;
        await peer.setRemoteDescription(answer);
        status.textContent = 'Código aceito. Abrindo o vídeo…';
        if (channel?.readyState !== 'open') watchVideoConnection();
      } else {
        pollTimer = setTimeout(pollAnswer, 900);
      }
    } catch (error) {
      if (closed || codeExpired) return;
      if ((error.retryable || error.name === 'TypeError') && ++pollFailures <= 8) {
        status.textContent = 'Reconectando ao servidor de pareamento…';
        pollTimer = setTimeout(pollAnswer, 1200);
      } else showError(error);
    }
  }

  dialog.querySelector('[data-close]').addEventListener('click', close, { signal });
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
      if (closed || connectionFailed) return;
      if (peer.connectionState === 'failed') showVideoFailure();
      else if (peer.connectionState === 'disconnected') {
        release();
        watchVideoConnection();
      } else if (peer.connectionState === 'connected' && channel?.readyState === 'open') {
        clearTimeout(connectionTimer);
      }
    },
    { signal },
  );
  document.body.append(dialog);
  dialog.showModal();
  if (host) {
    peer.addEventListener('datachannel', event => bindChannel(event.channel), { signal });
    form.addEventListener(
      'submit',
      async event => {
        event.preventDefault();
        if (connect.disabled) return;
        connect.disabled = true;
        status.classList.remove('phone-link-error');
        status.textContent = 'Conectando ao computador…';
        const code = codeInput.value;
        try {
          const { offer, claim } = await pairing('join', { code }, signal);
          await peer.setRemoteDescription(offer);
          stream = canvas.captureStream(24);
          for (const track of stream.getVideoTracks()) peer.addTrack(track, stream);
          const answer = await prepareDescription(peer, await peer.createAnswer());
          await pairing('answer', { code, claim, answer }, signal);
          if (channel?.readyState !== 'open') watchVideoConnection();
        } catch (error) {
          showError(error);
          if (!closed && !peer.remoteDescription) connect.disabled = false;
        }
      },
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
    const renew = dialog.querySelector('[data-renew]');
    renew.addEventListener(
      'click',
      () => {
        close();
        if (onRenew) onRenew();
        else openPhoneLink({ onClose });
      },
      { signal },
    );
    status.textContent = 'Gerando código…';
    (async () => {
      const offer = await prepareDescription(peer, await peer.createOffer());
      room = await pairing('create', { offer }, signal);
      if (closed) {
        pairing('cancel', room).catch(() => {});
        return;
      }
      dialog.querySelector('output').textContent = room.code;
      status.textContent = 'Aguardando o celular.';
      startCountdown();
      pollAnswer();
    })().catch(showError);
    const stage = dialog.querySelector('.phone-link-stage');
    const expand = stage.querySelector('[data-expand]');
    expand.addEventListener(
      'click',
      () => {
        const expanded = dialog.classList.toggle('phone-link-expanded');
        expand.setAttribute('aria-pressed', String(expanded));
        expand.textContent = expanded ? 'Reduzir vídeo' : 'Expandir vídeo';
      },
      { signal },
    );
    for (const button of stage.querySelectorAll('[data-action]')) {
      button.addEventListener('click', () => send('action', button.dataset.action), { signal });
    }
    for (const button of stage.querySelectorAll('[data-move]')) {
      const code = button.dataset.move;
      button.addEventListener(
        'pointerdown',
        event => {
          if (event.button !== 0) return;
          button.setPointerCapture(event.pointerId);
          pointerKeys.set(event.pointerId, code);
          publishKeys();
        },
        { signal },
      );
      const releasePointer = event => {
        if (pointerKeys.delete(event.pointerId)) publishKeys();
      };
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, releasePointer, { signal });
      }
      button.addEventListener(
        'keydown',
        event => {
          if (event.code !== 'Space' && event.code !== 'Enter') return;
          event.preventDefault();
          if (!event.repeat) {
            pointerKeys.set(button, code);
            publishKeys();
          }
        },
        { signal },
      );
      const releaseButton = () => {
        if (pointerKeys.delete(button)) publishKeys();
      };
      button.addEventListener('keyup', releaseButton, { signal });
      button.addEventListener('blur', releaseButton, { signal });
    }
    video.addEventListener(
      'pointerdown',
      event => {
        if (event.button === 0 && event.isPrimary !== false) send('action', 'KeyE');
      },
      { signal },
    );
    dialog.addEventListener(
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
    dialog.addEventListener(
      'keyup',
      event => {
        if (held.delete(event.code)) publishKeys();
      },
      { signal },
    );
    dialog.addEventListener(
      'focusout',
      event => {
        if (!dialog.contains(event.relatedTarget)) release();
      },
      { signal },
    );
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
