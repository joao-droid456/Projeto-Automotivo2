const keys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
const actions = new Set(['KeyE', 'KeyR']);
const inputRefreshMs = 300;
const inputExpiryMs = 1200;
const iceGatheringTimeoutMs = 5000;
const connectionTimeoutMs = 25000;
const captureFrameRate = 30;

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

async function prepareDescription(peer, description, signal) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete' && !signal.aborted) {
    await new Promise(resolve => {
      const done = () => {
        clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange', check);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const check = () => {
        if (peer.iceGatheringState === 'complete') done();
      };
      const timer = setTimeout(done, iceGatheringTimeoutMs);
      peer.addEventListener('icegatheringstatechange', check);
      signal.addEventListener('abort', done, { once: true });
      check();
    });
  }
  signal.throwIfAborted();
  return peer.localDescription.toJSON();
}

export function openPhoneLink({ canvas, input, beforeCapture, onClose, onRenew } = {}) {
  const host = Boolean(canvas);
  if (!globalThis.RTCPeerConnection || (host && typeof canvas.captureStream !== 'function')) {
    throw new Error('Este navegador não oferece o espelhamento por WebRTC.');
  }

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
          <div class="phone-link-view">
            <video autoplay muted playsinline tabindex="0" aria-label="Cena do jogo. Use WASD para andar. Aponte o celular para um equipamento próximo e pressione E para interagir."></video>
          </div>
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
  // A digitação do código e os controles remotos pertencem só a este diálogo.
  dialog.addEventListener('keydown', event => event.stopPropagation(), { signal });
  const status = dialog.querySelector('[role="status"]');
  const form = dialog.querySelector('form');
  const codeInput = dialog.querySelector('input');
  const connect = dialog.querySelector('[data-connect]');
  const video = dialog.querySelector('video');
  const expiration = dialog.querySelector('[data-expiration]');
  const clock = expiration?.querySelector('[role="timer"]');
  const peer = new globalThis.RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });
  const held = new Set();
  const pointerKeys = new Map();
  let stream;
  let restoreCapture;
  let channel;
  let closed = false;
  let inputTimer;
  let pollTimer;
  let countdown;
  let codeExpired = false;
  let connectionTimer;
  let videoPlaying = false;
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
    stopCapture();
    dialog.close();
    dialog.remove();
    onClose?.();
  }

  function stopCapture() {
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
    restoreCapture?.();
    restoreCapture = undefined;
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
    channel.addEventListener('open', updateConnection, { signal });
    channel.addEventListener('close', () => showVideoFailure(), { signal });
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

  function updateConnection() {
    if (closed || connectionFailed || peer.connectionState !== 'connected' || channel?.readyState !== 'open')
      return;
    if (!host && !videoPlaying) return;
    clearTimeout(connectionTimer);
    if (host) dialog.close();
    else if (!dialog.classList.contains('phone-link-playing')) {
      dialog.classList.remove('phone-link-receiving');
      dialog.classList.add('phone-link-playing');
      video.focus();
    }
  }

  function showVideoFailure(error) {
    if (closed || connectionFailed) return;
    connectionFailed = true;
    const connected = peer.connectionState === 'connected' && channel?.readyState === 'open';
    clearTimeout(connectionTimer);
    release();
    peer.close();
    stopCapture();
    if (video) video.srcObject = null;
    dialog.classList.remove('phone-link-receiving', 'phone-link-playing', 'phone-link-expanded');
    if (!dialog.open) dialog.showModal();
    let message = 'O WebRTC não conseguiu conectar os aparelhos diretamente. Gere um novo código no PC.';
    if (host || videoPlaying) {
      message =
        'A transmissão direta falhou. Reabra o compartilhamento no celular e gere um novo código no PC.';
    } else if (connected) {
      message =
        'O WebRTC conectou, mas o PC não recebeu vídeo. Mantenha o jogo aberto no celular e tente novamente.';
    }
    showError(error ?? new Error(message));
  }

  function watchVideoConnection() {
    clearTimeout(connectionTimer);
    connectionTimer = setTimeout(() => showVideoFailure(), connectionTimeoutMs);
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
        status.classList.remove('phone-link-error');
        status.textContent = 'Código aceito. Abrindo o vídeo…';
        watchVideoConnection();
        await peer.setRemoteDescription(answer).catch(showVideoFailure);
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
      } else updateConnection();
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
        let joined = false;
        try {
          const { offer, claim } = await pairing('join', { code }, signal);
          if (closed) return;
          joined = true;
          watchVideoConnection();
          await peer.setRemoteDescription(offer);
          if (closed || connectionFailed) return;
          restoreCapture = beforeCapture?.();
          stream = canvas.captureStream(captureFrameRate);
          for (const track of stream.getVideoTracks()) {
            track.contentHint = 'motion';
            const sender = peer.addTrack(track, stream);
            const parameters = sender.getParameters();
            parameters.encodings ??= [{}];
            for (const encoding of parameters.encodings) {
              encoding.maxBitrate = 2500000;
              encoding.maxFramerate = captureFrameRate;
            }
            parameters.degradationPreference = 'maintain-framerate';
            await sender.setParameters(parameters).catch(() => {});
          }
          const answer = await prepareDescription(peer, await peer.createAnswer(), signal);
          await pairing('answer', { code, claim, answer }, signal);
        } catch (error) {
          if (joined) showVideoFailure(error);
          else if (!closed) {
            showError(error);
            connect.disabled = false;
          }
        }
      },
      { signal },
    );
  } else {
    bindChannel(peer.createDataChannel('game-input'));
    peer.addTransceiver('video', { direction: 'recvonly' });
    video.addEventListener(
      'playing',
      () => {
        videoPlaying = true;
        updateConnection();
      },
      { signal },
    );
    peer.addEventListener(
      'track',
      event => {
        dialog.classList.add('phone-link-receiving');
        video.srcObject = event.streams[0] ?? new globalThis.MediaStream([event.track]);
        video.play().catch(() => {});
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
      const offer = await prepareDescription(peer, await peer.createOffer(), signal);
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
    stage.addEventListener(
      'pointerdown',
      event => {
        if (event.target === video && event.button === 0 && event.isPrimary !== false) send('action', 'KeyE');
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
