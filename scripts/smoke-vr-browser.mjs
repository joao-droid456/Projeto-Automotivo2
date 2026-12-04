// Connects to a separate Chromium test profile; does not launch or install a browser.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import viteConfig from '../vite.config.js';

const baseURL = (
  process.env.SMOKE_BASE_URL || new URL(viteConfig.base, 'http://127.0.0.1:5175').href
).replace(/\/+$/, '');
const debugURL = process.env.SMOKE_DEBUG_URL || 'http://127.0.0.1:9225';
const pages = await (await fetch(`${debugURL}/json`)).json();
const page = pages.find(candidate => candidate.type === 'page');
assert.ok(page, 'Abra um Chromium com remote-debugging em um perfil de teste separado.');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

const pending = new Map();
const errors = [];
const warnings = [];
const failedRequests = [];
let sequence = 0;
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
  else if (message.method === 'Runtime.consoleAPICalled') {
    const entry = message.params;
    if (entry.type === 'error') errors.push(entry);
    if (entry.type === 'warning') warnings.push(entry);
  } else if (message.method === 'Network.loadingFailed' && !message.params.canceled) {
    failedRequests.push(message.params);
  }
});

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timeout: ${method}`));
    }, 30000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}

async function waitFor(expression) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Condição não atendida: ${expression}`);
}

async function key(code, keyCode, type) {
  await send('Input.dispatchKeyEvent', {
    type,
    code,
    key: code,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  });
}

const report = {
  baseURL,
  checks: [],
  errors,
  warnings,
  failedRequests,
  hardwareValidationRequired: true,
};
try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      class SimulatedDeviceOrientationEvent extends Event {
        constructor(type = 'deviceorientation', init = {}) {
          super(type);
          Object.assign(this, { alpha: 0, beta: 0, gamma: 0 }, init);
        }
      }
      Object.defineProperty(window, 'DeviceOrientationEvent', {
        configurable: true,
        value: SimulatedDeviceOrientationEvent,
      });
      window.dispatchOrientation = (alpha, beta = 0, gamma = 0) => {
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha, beta, gamma }));
      };
    `,
  });

  await send('Page.navigate', { url: `${baseURL}/` });
  await waitFor(
    "document.querySelector('#home') && !document.querySelector('#home').classList.contains('hidden')",
  );
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#enter-vr')).display"), 'none');
  assert.equal(
    await evaluate("getComputedStyle(document.querySelector('#enter-cardboard')).display"),
    'none',
  );
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.reload');
  await waitFor("document.querySelector('#enter-vr') && !document.querySelector('#enter-vr').disabled");
  await send('Runtime.evaluate', {
    expression: "document.querySelector('#enter-vr').click()",
    userGesture: true,
  });
  await waitFor("document.body.classList.contains('vr-active')");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#hud')).display"), 'none');
  assert.equal(await evaluate("document.querySelector('#phone-view-controls').hidden"), false);
  const phoneShot = await send('Page.captureScreenshot', { format: 'png' });
  await mkdir('.browser-refactor', { recursive: true });
  await writeFile('.browser-refactor/vr-phone.png', Buffer.from(phoneShot.data, 'base64'));
  assert.equal(await evaluate("document.querySelector('#phone-vr').getAttribute('aria-pressed')"), 'false');
  await evaluate("document.querySelector('#phone-vr').click()");
  await evaluate(`(() => {
    const open = document.querySelector('.viewer-alignment[open]');
    if (!open) document.querySelector('#phone-align').click();
    const form = document.querySelector('.viewer-alignment form');
    form.elements.spacing.value = '-150';
    form.elements.spacing.dispatchEvent(new Event('input'));
    form.requestSubmit();
  })()`);
  assert.equal(await evaluate("document.querySelector('.viewer-alignment[open]') === null"), true);
  assert.equal(
    await evaluate("JSON.parse(localStorage.getItem('oficina.mobile-vr.viewer.v1')).screenWidth"),
    0.15,
  );
  assert.equal(await evaluate("document.querySelector('#phone-vr').getAttribute('aria-pressed')"), 'true');
  assert.equal(await evaluate("document.querySelector('#share-phone').hidden"), true);
  assert.equal(await evaluate("document.querySelector('#phone-swap-eyes').hidden"), false);
  await evaluate("document.querySelector('#phone-swap-eyes').click()");
  assert.equal(
    await evaluate("document.querySelector('#phone-swap-eyes').getAttribute('aria-pressed')"),
    'true',
  );
  await evaluate("document.querySelector('#phone-swap-eyes').click()");
  assert.equal(
    await evaluate("document.querySelector('#phone-swap-eyes').getAttribute('aria-pressed')"),
    'false',
  );
  const splitShot = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile('.browser-refactor/vr-phone-split.png', Buffer.from(splitShot.data, 'base64'));
  await evaluate("document.querySelector('#phone-vr').click()");
  assert.equal(await evaluate("document.querySelector('#phone-vr').getAttribute('aria-pressed')"), 'false');
  assert.equal(await evaluate("document.querySelector('#share-phone').hidden"), false);
  assert.equal(await evaluate("document.querySelector('#phone-swap-eyes').hidden"), true);
  const pairingKeyboard = await evaluate(`(async () => {
    const { CarRepairTool } = await import('${baseURL}/src/systems/CarRepairTool.js');
    const original = CarRepairTool.prototype.equip;
    let equipped = 0;
    CarRepairTool.prototype.equip = () => { equipped++; };
    try {
      document.querySelector('#share-phone').click();
      const field = document.querySelector('#pairing-code');
      field.focus();
      for (const digit of '202622') {
        field.dispatchEvent(new KeyboardEvent('keydown', {
          key: digit, code: 'Digit' + digit, bubbles: true, cancelable: true,
        }));
      }
      document.querySelector('dialog.phone-link [data-close]').click();
      return equipped;
    } finally {
      CarRepairTool.prototype.equip = original;
    }
  })()`);
  assert.equal(pairingKeyboard, 0);
  report.checks.push('Código de pareamento com 2 não equipa a ferramenta');
  report.checks.push('Botão VR alterna tela dividida e visão única dentro do modo celular');
  await key('KeyR', 82, 'keyDown');
  await key('KeyR', 82, 'keyUp');
  await key('Escape', 27, 'keyDown');
  await key('Escape', 27, 'keyUp');
  await waitFor("!document.body.classList.contains('vr-active')");
  assert.equal(
    await evaluate("!document.querySelector('#modal-backdrop').classList.contains('hidden')"),
    true,
  );
  report.checks.push('Entrada fica oculta no PC, abre o modo celular e retorna à pausa');

  await send('Page.navigate', { url: `${baseURL}/` });
  await waitFor(
    "document.querySelector('#enter-cardboard') && !document.querySelector('#enter-cardboard').disabled",
  );
  await send('Runtime.evaluate', {
    expression: "document.querySelector('#enter-cardboard').click()",
    userGesture: true,
  });
  await waitFor("document.querySelector('#phone-vr').getAttribute('aria-pressed') === 'true'");
  assert.equal(await evaluate("document.body.classList.contains('vr-active')"), true);
  assert.equal(await evaluate("document.querySelector('#share-phone').hidden"), true);
  assert.equal(
    await evaluate(`(() => {
    const button = document.querySelector('#phone-vr');
    const rect = button.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.top >= 0 &&
      rect.right <= innerWidth && document.elementFromPoint(
        rect.left + rect.width / 2, rect.top + rect.height / 2,
      ) === button;
  })()`),
    true,
  );
  await evaluate("document.querySelector('#phone-vr').click()");
  assert.equal(await evaluate("document.querySelector('#phone-vr').getAttribute('aria-pressed')"), 'false');
  await evaluate("document.querySelector('#phone-exit').click()");
  await waitFor("!document.body.classList.contains('vr-active')");
  report.checks.push('Entrada VR da tela inicial abre Cardboard e permite voltar à visão única');

  await send('Page.navigate', { url: `${baseURL}/tests/browser-harness.html` });
  await waitFor('Boolean(window.smoke)');
  const integration = await evaluate(`(async () => {
    const { engine } = smoke;
    const vr = engine.vr;
    engine.loop.stop();
    vr.support = {
      secureContext: true,
      canUseWebXR: false,
      canUseCardboard: true,
      recommended: 'cardboard',
    };
    const originalParent = engine.camera.parent;
    const originalPosition = engine.camera.position.clone();
    const entered = await vr.enter('cardboard');
    const updateFrames = count => {
      for (let index = 0; index < count; index++) vr.update(1 / 60);
    };
    window.dispatchOrientation(0);
    updateFrames(90);
    const initialQuaternion = engine.camera.quaternion.clone();
    window.dispatchOrientation(90);
    updateFrames(90);
    const turned = engine.camera.quaternion.angleTo(initialQuaternion) > 0.5;
    vr.recenter();
    updateFrames(90);
    const recentered = engine.camera.quaternion.angleTo(initialQuaternion) < 0.02;

    engine.vrMovement.reset();
    const fixedPosition = vr.rig.position.clone();
    engine.vrMovement.update(1 / 60);
    const fixed = vr.rig.position.distanceTo(fixedPosition) < 1e-8;

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    vr.input.update();
    for (let index = 0; index < 60; index++) engine.vrMovement.update(1 / 60);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
    const moved = vr.rig.position.distanceTo(fixedPosition) > 0.1;

    const renders = [];
    const originalRender = engine.renderer.render.bind(engine.renderer);
    engine.renderer.render = (scene, camera) => {
      const target = engine.renderer.getRenderTarget();
      if (scene === engine.scene) renders.push({ width: target.viewport.z, camera, target });
      originalRender(scene, camera);
    };
    vr.render(engine.scene, engine.camera);
    engine.renderer.render = originalRender;
    const stereo = renders.length === 2 && renders[0].target !== renders[1].target
      && Math.abs(renders[0].width - renders[1].width) < 0.001
      && renders[0].camera !== renders[1].camera;
    const gl = engine.renderer.getContext();
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const pixel = new Uint8Array(4);
    const blackAt = (x, y) => {
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel[0] < 3 && pixel[1] < 3 && pixel[2] < 3;
    };
    const lensMask = blackAt(1, 1) && blackAt(width - 2, height - 2)
      && blackAt(Math.floor(width / 2), Math.floor(height / 2))
      && blackAt(1, Math.floor(height / 2));

    // Ensaio de roteamento por pixels: o olho esquerdo recebe vermelho e o direito azul.
    const colorScene = new smoke.THREE.Scene();
    colorScene.background = new smoke.THREE.Color();
    const savedProfile = { ...vr.stereo.profile };
    vr.stereo.configure({ lensSeparation: 0.06, screenWidth: 0.12, lensCenterY: 0.5 });
    const readEye = fraction => {
      gl.readPixels(Math.floor(width * fraction), Math.floor(height * 0.5), 1, 1,
        gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return [...pixel];
    };
    let correctEyes, swappedEyes, alignmentMarks;
    try {
      engine.renderer.render = (scene, camera) => {
        if (scene === colorScene) colorScene.background.set(camera === vr.stereo.stereo.cameraL ? '#ff0000' : '#0000ff');
        originalRender(scene, camera);
      };
      vr.stereo.render(colorScene, engine.camera);
      let a = readEye(0.25), b = readEye(0.75);
      correctEyes = a[0] > 150 && a[2] < 5 && b[2] > 150 && b[0] < 5;
      vr.stereo.setEyesSwapped(true);
      vr.stereo.render(colorScene, engine.camera);
      a = readEye(0.25); b = readEye(0.75);
      swappedEyes = a[2] > 150 && a[0] < 5 && b[0] > 150 && b[2] < 5;
      vr.stereo.configure({ screenWidth: 0.15 });
      vr.stereo.setCalibration(true);
      vr.stereo.render(colorScene, engine.camera);
      // Eixos em 30% e 70%: lentes a 60 mm numa tela de 150 mm.
      const leftX = Math.round(width * 0.3), rightX = Math.round(width * 0.7);
      const centerY = Math.floor(height / 2);
      const delta = Math.max(2, Math.round(width * 0.042 * 0.035 / 0.15));
      const lit = (x, y) => {
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return Math.min(pixel[0], pixel[1], pixel[2]) > 100;
      };
      alignmentMarks = lit(leftX, centerY + delta) && blackAt(leftX + delta, centerY)
        && lit(rightX + delta, centerY) && blackAt(rightX, centerY + delta);
    } finally {
      engine.renderer.render = originalRender;
      vr.stereo.setCalibration(false);
      vr.stereo.setEyesSwapped(false);
      vr.stereo.configure(savedProfile);
    }

    await vr.exit();
    return {
      entered,
      turned,
      recentered,
      fixed,
      moved,
      stereo,
      lensMask,
      correctEyes,
      swappedEyes,
      alignmentMarks,
      renderCount: renders.length,
      restoredParent: engine.camera.parent === originalParent,
      restoredPosition: engine.camera.position.distanceTo(originalPosition) < 1e-8,
      inactive: !vr.active && !vr.entered,
    };
  })()`);
  assert.deepEqual(integration, {
    entered: true,
    turned: true,
    recentered: true,
    fixed: true,
    moved: true,
    stereo: true,
    lensMask: true,
    correctEyes: true,
    swappedEyes: true,
    alignmentMarks: true,
    renderCount: 2,
    restoredParent: true,
    restoredPosition: true,
    inactive: true,
  });
  report.integration = integration;
  report.checks.push(
    'Sensores, recentralização, posição fixa, teclado, estereoscopia e restauração da câmera passaram',
  );

  const phoneIntegration = await evaluate(`(async () => {
    const { engine } = smoke;
    const vr = engine.vr;
    vr.support = {
      secureContext: true,
      canUseWebXR: false,
      canUsePhone: true,
      canUseCardboard: true,
      recommended: 'phone',
    };
    const entered = await vr.enter('phone');
    window.dispatchOrientation(0, 90);
    vr.update(0);
    const before = engine.camera.quaternion.clone();
    window.dispatchOrientation(120, 90);
    for (let index = 0; index < 90; index++) vr.update(1 / 60);
    const turned = engine.camera.quaternion.angleTo(before) > 0.5;
    const renders = [];
    const originalRender = engine.renderer.render.bind(engine.renderer);
    engine.renderer.render = (scene, camera) => {
      const viewport = engine.renderer.getViewport(new smoke.THREE.Vector4());
      renders.push({ camera, width: viewport.z });
      originalRender(scene, camera);
    };
    vr.render(engine.scene, engine.camera);
    engine.renderer.render = originalRender;
    const size = engine.renderer.getSize(new smoke.THREE.Vector2());
    const fullscreen = renders.length === 1
      && renders[0].camera === engine.camera
      && Math.abs(renders[0].width - size.x) < 0.001;
    await vr.exit();
    return {
      entered,
      turned,
      fullscreen,
      renderCount: renders.length,
      inactive: !vr.active && !vr.entered,
    };
  })()`);
  assert.deepEqual(phoneIntegration, {
    entered: true,
    turned: true,
    fullscreen: true,
    renderCount: 1,
    inactive: true,
  });
  report.phoneIntegration = phoneIntegration;
  report.checks.push('Modo celular usa sensores e renderiza um único quadro em tela inteira');
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(failedRequests, []);
  await writeFile('.browser-refactor/vr-results.json', `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
} finally {
  socket.close();
}
