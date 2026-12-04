import test from 'node:test';
import assert from 'node:assert/strict';
import { Euler, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { detectVRSupport, getVRCapabilities } from '../src/vr/Compatibility.js';
import { DeviceOrientationController } from '../src/vr/DeviceOrientationController.js';
import { StereoRenderer } from '../src/vr/StereoRenderer.js';
import { VRHUD } from '../src/vr/VRHUD.js';
import { VRInput } from '../src/vr/VRInput.js';
import { VRManager } from '../src/vr/VRManager.js';

function orientationEvent(alpha, beta = 90, gamma = 0) {
  return { alpha, beta, gamma };
}

test('compatibilidade bloqueia VR em contexto inseguro mesmo com sensores e XR', async () => {
  const env = {
    isSecureContext: false,
    navigator: { xr: { requestSession() {}, isSessionSupported: async () => true } },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
  };
  const capabilities = getVRCapabilities(env);
  const support = await detectVRSupport(env);
  assert.equal(capabilities.secureContext, false);
  assert.equal(capabilities.webXR, true);
  assert.equal(capabilities.deviceOrientation, true);
  assert.equal(support.canUseWebXR, false);
  assert.equal(support.canUseCardboard, false);
  assert.equal(support.recommended, null);
});

test('compatibilidade prefere WebXR quando a sessão imersiva é suportada', async () => {
  const env = {
    isSecureContext: true,
    navigator: { xr: { requestSession() {}, isSessionSupported: async mode => mode === 'immersive-vr' } },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
  };
  const support = await detectVRSupport(env);
  assert.equal(support.canUseWebXR, true);
  assert.equal(support.canUseCardboard, true);
  assert.equal(support.recommended, 'webxr');
});

test('compatibilidade usa Cardboard quando WebXR falha ou não existe', async () => {
  const env = {
    isSecureContext: true,
    navigator: { xr: { requestSession() {}, isSessionSupported: async () => false } },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
  };
  const support = await detectVRSupport(env);
  assert.equal(support.canUseWebXR, false);
  assert.equal(support.canUseCardboard, true);
  assert.equal(support.recommended, 'cardboard');
});

test('compatibilidade prefere o modo celular em tela cheia quando há sensores e toque', async () => {
  const env = {
    isSecureContext: true,
    navigator: {
      xr: { requestSession() {}, isSessionSupported: async () => false },
      maxTouchPoints: 5,
    },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    matchMedia: () => ({ matches: true }),
  };
  const support = await detectVRSupport(env);
  assert.equal(support.canUsePhone, true);
  assert.equal(support.canUseCardboard, true);
  assert.equal(support.recommended, 'phone');
});

test('compatibilidade mantém Cardboard quando não há indicação de dispositivo de toque', async () => {
  const env = {
    isSecureContext: true,
    navigator: {
      xr: { requestSession() {}, isSessionSupported: async () => false },
      maxTouchPoints: 0,
    },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    matchMedia: () => ({ matches: false }),
  };
  const support = await detectVRSupport(env);
  assert.equal(support.canUsePhone, false);
  assert.equal(support.canUseCardboard, true);
  assert.equal(support.recommended, 'cardboard');
});

test('compatibilidade informa indisponibilidade quando não há XR nem sensores', async () => {
  const env = { isSecureContext: true, navigator: {} };
  const support = await detectVRSupport(env);
  assert.equal(support.canUseWebXR, false);
  assert.equal(support.canUseCardboard, false);
  assert.equal(support.recommended, null);
});

test('orientação solicita permissão iOS antes de registrar o sensor', async () => {
  const listeners = [];
  let permissionCalls = 0;
  const camera = new PerspectiveCamera();
  const env = {
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    addEventListener(name, listener) {
      listeners.push([name, listener]);
    },
    removeEventListener() {},
  };
  env.DeviceOrientationEvent.requestPermission = async () => {
    permissionCalls += 1;
    return 'granted';
  };
  const controller = new DeviceOrientationController(camera, { target: env });
  await controller.enable();
  assert.equal(permissionCalls, 1);
  assert.equal(controller.enabled, true);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0][0], 'deviceorientation');
  controller.disable();
  assert.equal(controller.enabled, false);
});

test('orientação não registra sensor quando a permissão é negada', async () => {
  const camera = new PerspectiveCamera();
  const env = {
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    addEventListener() {
      assert.fail('sensor não deve ser registrado sem permissão');
    },
    removeEventListener() {},
  };
  env.DeviceOrientationEvent.requestPermission = async () => 'denied';
  const controller = new DeviceOrientationController(camera, { target: env });
  await assert.rejects(controller.enable(), /permissão/i);
  assert.equal(controller.enabled, false);
});

test('orientação suaviza a pose e ignora eventos sem dados', () => {
  const camera = new PerspectiveCamera();
  const env = {
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    addEventListener() {},
    removeEventListener() {},
    screen: { orientation: { angle: 0 } },
  };
  const controller = new DeviceOrientationController(camera, { target: env, smoothing: 12 });
  controller.enable();
  const before = camera.quaternion.clone();
  controller.onOrientation(orientationEvent(null, null, null));
  controller.update(1);
  assert.ok(camera.quaternion.angleTo(before) < 1e-6);
  controller.onOrientation(orientationEvent(0));
  controller.update(0);
  controller.onOrientation(orientationEvent(90));
  controller.update(1 / 120);
  const firstStep = camera.quaternion.clone();
  controller.update(1);
  assert.ok(camera.quaternion.angleTo(firstStep) > 0.01);
  const euler = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  assert.ok(Math.abs(euler.y) > 0.5);
  controller.disable();
});

test('recentralização remove o yaw atual sem nivegar pitch e roll', () => {
  const camera = new PerspectiveCamera();
  const env = {
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    addEventListener() {},
    removeEventListener() {},
    screen: { orientation: { angle: 0 } },
  };
  const controller = new DeviceOrientationController(camera, { target: env, smoothing: 1000 });
  controller.enable();
  controller.onOrientation(orientationEvent(90, 20, 10));
  controller.update(1);
  const before = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  controller.recenter();
  controller.update(1);
  const after = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  assert.ok(Math.abs(after.y) < 1e-5);
  assert.ok(Math.abs(after.x - before.x) < 1e-5);
  assert.ok(Math.abs(after.z - before.z) < 1e-5);
  controller.recenter(Math.PI);
  controller.update(1);
  const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  assert.ok(forward.z > 0, 'No carro, a referência frontal deve apontar para +Z');
  const drivingPose = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  assert.ok(Math.abs(drivingPose.x - before.x) < 1e-5);
  assert.ok(Math.abs(drivingPose.z - before.z) < 1e-5);
  controller.disable();
});

test('quaternion de orientação responde à rotação da tela sem depender de window', () => {
  const env = {
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    addEventListener() {},
    removeEventListener() {},
    screen: { orientation: { angle: 90 } },
  };
  const camera = new PerspectiveCamera();
  const controller = new DeviceOrientationController(camera, { target: env, smoothing: 1000 });
  controller.enable();
  controller.onOrientation(orientationEvent(0));
  controller.update(1);
  const rotated = camera.quaternion.clone();
  env.screen.orientation.angle = 0;
  controller.onOrientation(orientationEvent(0));
  controller.update(1);
  assert.ok(rotated.angleTo(camera.quaternion) > 0.1);
  controller.disable();
});

test('vetores temporários de orientação não vazam entre instâncias', () => {
  const first = new DeviceOrientationController(new PerspectiveCamera());
  const second = new DeviceOrientationController(new PerspectiveCamera());
  assert.notEqual(first.targetQuaternion, second.targetQuaternion);
  assert.notEqual(first.upAxis, second.upAxis);
  assert.ok(first.upAxis.isVector3);
  assert.ok(first.targetQuaternion.isQuaternion);
  assert.equal(first.screenQuaternion.isQuaternion, true);
});

function createRendererDouble() {
  const calls = [];
  return {
    calls,
    autoClear: true,
    scissorTest: false,
    renderTarget: null,
    getRenderTarget() {
      return this.renderTarget;
    },
    setRenderTarget(target) {
      this.renderTarget = target;
      calls.push(['target', target]);
    },
    getSize(target) {
      return target.set(1200, 800);
    },
    getViewport(target) {
      return target.set(0, 0, 1200, 800);
    },
    getScissor(target) {
      return target.set(0, 0, 1200, 800);
    },
    getScissorTest() {
      return this.scissorTest;
    },
    setScissorTest(value) {
      this.scissorTest = value;
      calls.push(['scissorTest', value]);
    },
    setViewport(...args) {
      calls.push(['viewport', ...args]);
    },
    setScissor(...args) {
      calls.push(['scissor', ...args]);
    },
    clear() {
      calls.push(['clear']);
    },
    render(scene, camera) {
      calls.push(['render', scene, camera]);
    },
  };
}

test('renderização estéreo usa duas câmeras e viewports independentes e restaura o estado', () => {
  const renderer = createRendererDouble();
  renderer.shadowMap = { enabled: true, autoUpdate: true };
  const shadowUpdates = [];
  const render = renderer.render.bind(renderer);
  renderer.render = (...args) => {
    shadowUpdates.push(renderer.shadowMap.autoUpdate);
    render(...args);
  };
  const camera = new PerspectiveCamera(65, 1200 / 800, 0.08, 100);
  camera.position.set(0, 1.65, 0);
  camera.updateMatrixWorld(true);
  const scene = new Scene();
  const stereo = new StereoRenderer(renderer);
  stereo.render(scene, camera);
  const renders = renderer.calls.filter(call => call[0] === 'render' && call[1] === scene);
  assert.equal(renders.length, 2);
  assert.equal(renders[0][2], stereo.stereo.cameraL);
  assert.equal(renders[1][2], stereo.stereo.cameraR);
  assert.notEqual(renders[0][2].projectionMatrix, renders[1][2].projectionMatrix);
  assert.deepEqual(
    renderer.calls.filter(call => call[0] === 'viewport'),
    [
      ['viewport', 0, 0, 1200, 800],
      ['viewport', 0, 0, 1200, 800],
    ],
  );
  assert.equal(renderer.autoClear, true);
  assert.equal(renderer.scissorTest, false);
  assert.deepEqual(shadowUpdates, [true, false, false]);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  const lastRender = renderer.calls.filter(call => call[0] === 'render').at(-1);
  assert.equal(lastRender[1], stereo.compositeScene);
  assert.equal(lastRender[2], stereo.compositeCamera);
  assert.equal(renderer.getRenderTarget(), null);
  assert.equal(stereo.targets[0].width, 600);
  assert.equal(stereo.targets[1].height, 800);
  stereo.dispose();
});

test('IPD muda a posição dos olhos sem alterar a projeção óptica nem a câmera principal', () => {
  const renderer = createRendererDouble();
  const camera = new PerspectiveCamera(65, 1.5, 0.08, 100);
  camera.updateMatrixWorld(true);
  const stereo = new StereoRenderer(renderer, { eyeSeparation: 0.064 });
  stereo.render(new Scene(), camera);
  const left = stereo.stereo.cameraL.projectionMatrix.clone();
  stereo.setEyeSeparation(0.072);
  stereo.render(new Scene(), camera);
  assert.equal(stereo.stereo.eyeSep, 0.072);
  assert.equal(camera.position.x, 0);
  assert.ok(stereo.stereo.cameraL.projectionMatrix.equals(left));
  assert.ok(Math.abs(stereo.stereo.cameraL.position.x + 0.036) < 1e-9);
  stereo.dispose();
});

test('máscara VR acompanha a rotação da tela e restaura o renderizador mesmo se falhar', () => {
  const renderer = createRendererDouble();
  let width = 844;
  let height = 390;
  renderer.getSize = target => target.set(width, height);
  renderer.scissorTest = true;
  renderer.shadowMap = { enabled: true, autoUpdate: true };
  const stereo = new StereoRenderer(renderer);
  const camera = new PerspectiveCamera(65, width / height, 0.08, 100);
  const scene = new Scene();
  stereo.render(scene, camera);
  const before = stereo.stereo.cameraL.projectionMatrix.clone();
  [width, height] = [height, width];
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.render = currentScene => {
    if (currentScene === stereo.compositeScene) throw new Error('falha na máscara');
  };
  assert.throws(() => stereo.render(scene, camera), /falha na máscara/);
  assert.equal(stereo.stereo.cameraL.projectionMatrix.equals(before), false);
  assert.equal(renderer.scissorTest, true);
  assert.equal(renderer.autoClear, true);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  assert.deepEqual(renderer.calls.filter(call => call[0] === 'viewport').at(-1), [
    'viewport',
    0,
    0,
    1200,
    800,
  ]);
  let disposed = 0;
  stereo.composite.geometry.addEventListener('dispose', () => disposed++);
  stereo.compositeMaterial.addEventListener('dispose', () => disposed++);
  for (const target of stereo.targets) target.addEventListener('dispose', () => disposed++);
  stereo.dispose();
  assert.equal(disposed, 4);
});

test('olhos compartilham a pose da cabeça e só a ordem de exibição muda ao inverter', () => {
  const renderer = createRendererDouble();
  const stereo = new StereoRenderer(renderer);
  const scene = new Scene();
  const rig = new Scene();
  scene.add(rig);
  const camera = new PerspectiveCamera(65, 1.5, 0.08, 100);
  camera.position.set(0, 1.65, 0);
  rig.add(camera);
  rig.position.set(3, 0, 7);
  rig.rotation.y = 0.8;
  camera.rotation.set(0.2, -0.3, 0, 'YXZ');
  stereo.render(scene, camera);
  const head = camera.getWorldPosition(new Vector3());
  const left = stereo.stereo.cameraL.getWorldPosition(new Vector3());
  const right = stereo.stereo.cameraR.getWorldPosition(new Vector3());
  assert.ok(left.clone().add(right).multiplyScalar(0.5).distanceTo(head) < 1e-9);
  assert.ok(Math.abs(left.distanceTo(right) - 0.064) < 1e-9);
  const orientation = camera.getWorldQuaternion(camera.quaternion.clone());
  for (const eye of [stereo.stereo.cameraL, stereo.stereo.cameraR]) {
    assert.ok(eye.getWorldQuaternion(orientation.clone()).angleTo(orientation) < 1e-7);
  }
  const focus = camera.localToWorld(new Vector3(0, 0, -1000000));
  const projectedLeft = focus.clone().project(stereo.stereo.cameraL);
  const projectedRight = focus.clone().project(stereo.stereo.cameraR);
  // Frusta assimétricos seguem os centros físicos das lentes, não um foco arbitrário de 10 m.
  assert.ok(Math.abs(projectedLeft.x + projectedRight.x) < 1e-7);
  assert.ok(Math.abs(projectedLeft.y - projectedRight.y) < 1e-7);
  const near = camera.localToWorld(new Vector3(0, 0, -1));
  assert.ok(near.clone().project(stereo.stereo.cameraL).x > projectedLeft.x);

  renderer.calls.length = 0;
  stereo.setEyesSwapped(true);
  stereo.render(scene, camera);
  const eyes = renderer.calls.filter(call => call[0] === 'render' && call[1] === scene);
  assert.equal(eyes[0][2], stereo.stereo.cameraL);
  assert.equal(eyes[1][2], stereo.stereo.cameraR);
  assert.equal(stereo.compositeMaterial.uniforms.swapped.value, true);
  assert.ok(stereo.stereo.cameraL.getWorldPosition(new Vector3()).distanceTo(left) < 1e-9);
  assert.ok(stereo.stereo.cameraR.getWorldPosition(new Vector3()).distanceTo(right) < 1e-9);
  stereo.setEyesSwapped(false);
  renderer.calls.length = 0;
  rig.rotation.y += 0.3;
  stereo.render(scene, camera);
  assert.equal(renderer.calls.find(call => call[0] === 'render')[2], stereo.stereo.cameraL);
  assert.ok(stereo.stereo.cameraL.getWorldPosition(new Vector3()).distanceTo(left) > 0.001);
  stereo.dispose();
});

test('HUD VR acompanha a câmera, atualiza status e destaca o botão focado', () => {
  const camera = new PerspectiveCamera();
  const scene = new Scene();
  scene.add(camera);
  const labels = [];
  const hud = new VRHUD(camera, {
    textureFactory(text) {
      labels.push(text);
      return new Texture();
    },
  });
  assert.equal(hud.root.parent, null);
  hud.anchor(scene);
  assert.equal(hud.root.parent, scene);
  assert.ok(hud.root.position.distanceTo(camera.position) >= 2);
  assert.equal(hud.root.visible, false);
  hud.setVisible(true);
  assert.equal(hud.root.visible, true);
  hud.setStatus('Olhar 3DoF');
  assert.equal(labels.at(-1), 'Olhar 3DoF');
  assert.equal(hud.status.material.map.isTexture, true);
  const exitScale = hud.exit.scale.x;
  hud.setFocused('exit');
  assert.ok(hud.exit.scale.x > exitScale);
  hud.setFocused(null);
  assert.equal(hud.exit.scale.x, exitScale);
  hud.dispose();
  assert.equal(hud.root.parent, null);
});

test('HUD VR dispara ações apenas dos botões conhecidos', () => {
  const camera = new PerspectiveCamera();
  const actions = [];
  const hud = new VRHUD(camera, {
    textureFactory: () => new Texture(),
    onAction: id => actions.push(id),
  });
  hud.trigger('recenter');
  hud.trigger('exit');
  hud.trigger('unknown');
  assert.deepEqual(actions, ['recenter', 'exit']);
  hud.dispose();
});

function createEventTargetDouble(navigator = {}) {
  const listeners = new Map();
  return {
    navigator,
    listeners,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) || []) listener(event);
    },
  };
}

test('entrada VR move por teclado e dispara interação, recentralização e saída', () => {
  const target = createEventTargetDouble();
  const actions = [];
  const input = new VRInput({
    target,
    onInteract: () => actions.push('interact'),
    onRecenter: () => actions.push('recenter'),
    onExit: () => actions.push('exit'),
  });
  input.setActive(true);
  assert.equal(input.hasExternalInput(), false);
  target.dispatch('keydown', { code: 'KeyW', target: { tagName: 'BODY' }, preventDefault() {} });
  input.update();
  assert.equal(input.move.y, -1);
  assert.equal(input.hasExternalInput(), true);
  target.dispatch('keydown', { code: 'KeyD', target: { tagName: 'BODY' }, preventDefault() {} });
  input.update();
  assert.equal(input.move.x, 1);
  for (const code of ['ShiftLeft', 'ShiftRight', 'Space']) {
    target.dispatch('keydown', { code, target: { tagName: 'BODY' }, preventDefault() {} });
    assert.equal(input.keys.has(code), true);
    target.dispatch('keyup', { code });
    assert.equal(input.keys.has(code), false);
  }
  target.dispatch('keyup', { code: 'KeyW' });
  target.dispatch('keyup', { code: 'KeyD' });
  input.update();
  assert.deepEqual(input.move, { x: 0, y: 0 });
  target.dispatch('keydown', { code: 'KeyE', target: { tagName: 'BODY' }, preventDefault() {} });
  target.dispatch('keydown', { code: 'KeyR', target: { tagName: 'BODY' }, preventDefault() {} });
  target.dispatch('keydown', { code: 'Escape', target: { tagName: 'BODY' }, preventDefault() {} });
  assert.deepEqual(actions, ['interact', 'recenter', 'exit']);
  input.dispose();
});

test('entrada VR aplica deadzone e borda dos botões do gamepad', () => {
  const buttons = [0, 1, 2].map(() => ({ pressed: false, value: 0 }));
  const target = createEventTargetDouble({
    getGamepads: () => [{ axes: [0.2, -0.75], buttons }],
  });
  const actions = [];
  const input = new VRInput({
    target,
    onInteract: () => actions.push('interact'),
    onRecenter: () => actions.push('recenter'),
  });
  input.setActive(true);
  input.update();
  assert.deepEqual(input.move, { x: 0.2, y: -0.75 });
  assert.equal(input.hasExternalInput(), true);
  buttons[0].pressed = buttons[0].value = 1;
  input.update();
  input.update();
  assert.deepEqual(actions, ['interact']);
  buttons[0].pressed = buttons[0].value = 0;
  input.update();
  buttons[1].pressed = buttons[1].value = 1;
  input.update();
  assert.deepEqual(actions, ['interact', 'recenter']);
  input.dispose();
});

test('entrada VR encaminha toque primário do canvas', () => {
  const target = createEventTargetDouble();
  let taps = 0;
  const input = new VRInput({ target, onTap: () => taps++ });
  input.setActive(true);
  target.dispatch('pointerdown', { button: 2, isPrimary: true });
  target.dispatch('pointerdown', { button: 0, isPrimary: false });
  target.dispatch('pointerdown', { button: 0, isPrimary: true });
  assert.equal(taps, 1);
  input.dispose();
});

function createVRRendererDouble() {
  const renderer = createRendererDouble();
  renderer.pixelRatio = 2;
  renderer.getPixelRatio = () => renderer.pixelRatio;
  renderer.setPixelRatio = value => {
    renderer.pixelRatio = value;
  };
  renderer.xr = {
    enabled: false,
    framebufferScaleFactor: 1,
    referenceSpaceType: null,
    session: null,
    setReferenceSpaceType(value) {
      this.referenceSpaceType = value;
    },
    async setSession(session) {
      this.session = session;
    },
    setFramebufferScaleFactor(value) {
      this.framebufferScaleFactor = value;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return renderer;
}

function createVREnv({ cardboard = true } = {}) {
  const env = createEventTargetDouble({});
  env.isSecureContext = true;
  if (cardboard) env.DeviceOrientationEvent = function DeviceOrientationEvent() {};
  return env;
}

test('VRManager entra em Cardboard com rig temporário e restaura a câmera ao sair', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(65, 1.5, 0.08, 100);
  camera.position.set(2, 1.65, 3);
  camera.rotation.set(0.1, 0.2, 0);
  scene.add(camera);
  camera.updateMatrixWorld(true);
  const savedPosition = camera.position.clone();
  const savedQuaternion = camera.quaternion.clone();
  const renderer = createVRRendererDouble();
  const manager = new VRManager(
    { scene, camera, renderer, config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { recommended: 'cardboard', canUseCardboard: true, canUseWebXR: false },
    },
  );
  await manager.enter('cardboard');
  assert.equal(manager.active, true);
  assert.equal(manager.mode, 'cardboard');
  assert.equal(camera.parent, manager.rig);
  assert.equal(manager.rig.parent, scene);
  assert.equal(camera.position.y, 1.65);
  assert.equal(manager.hud.root.visible, true);
  assert.equal(renderer.pixelRatio, 1.25);
  await manager.exit();
  assert.equal(manager.active, false);
  assert.equal(camera.parent, scene);
  assert.ok(camera.position.distanceTo(savedPosition) < 1e-6);
  assert.ok(camera.quaternion.angleTo(savedQuaternion) < 1e-6);
  assert.equal(renderer.pixelRatio, 2);
  assert.equal(manager.hud.root.visible, false);
  manager.dispose();
});

test('VRManager usa tela inteira e sensores no modo celular', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(65, 1.5, 0.08, 100);
  camera.position.set(0, 1.65, 0);
  scene.add(camera);
  const target = createVREnv();
  const renderer = createVRRendererDouble();
  const manager = new VRManager(
    { scene, camera, renderer, config: { eyeHeight: 1.65 } },
    {
      target,
      textureFactory: () => new Texture(),
      support: { recommended: 'phone', canUsePhone: true, canUseCardboard: true, canUseWebXR: false },
    },
  );
  await manager.enter('phone');
  assert.equal(manager.active, true);
  assert.equal(manager.mode, 'phone');
  assert.equal(manager.orientation.enabled, true);
  assert.equal(renderer.pixelRatio, 1.25);
  manager.setPhoneSharing(true);
  assert.equal(renderer.pixelRatio, 1.5);
  manager.setBasePixelRatio(0.75);
  assert.equal(renderer.pixelRatio, 0.75);
  manager.setBasePixelRatio(1.5);
  assert.equal(renderer.pixelRatio, 1.5);
  manager.setPhoneSharing(false);
  assert.equal(renderer.pixelRatio, 1.25);
  target.dispatch('deviceorientation', orientationEvent(0));
  manager.update(0);
  const before = camera.quaternion.clone();
  target.dispatch('deviceorientation', orientationEvent(90));
  manager.update(1 / 60);
  assert.ok(camera.quaternion.angleTo(before) > 0.001);
  manager.engine.driving = { active: true };
  target.dispatch('deviceorientation', orientationEvent(90, 90));
  manager.recenter();
  manager.update(1);
  assert.ok(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion).z > 0.99);
  manager.render(scene, camera);
  const renders = renderer.calls.filter(call => call[0] === 'render');
  assert.equal(renders.length, 1);
  assert.equal(renders[0][2], camera);
  assert.equal(
    renderer.calls.some(call => call[0] === 'viewport'),
    false,
  );
  await manager.exit();
  assert.equal(renderer.pixelRatio, 1.5);
  manager.dispose();
});

test('alternar VR no celular preserva sensores e posição e muda a renderização por olho', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(65, 2, 0.08, 100);
  camera.position.set(2, 1.65, 3);
  scene.add(camera);
  const originalPosition = camera.position.clone();
  const target = createVREnv();
  const renderer = createVRRendererDouble();
  const manager = new VRManager(
    { scene, camera, renderer, config: { eyeHeight: 1.65 } },
    {
      target,
      textureFactory: () => new Texture(),
      support: { canUsePhone: true, canUseCardboard: true },
    },
  );
  assert.equal(manager.setPhoneVR(true), false);
  await manager.enter('phone');
  target.dispatch('deviceorientation', orientationEvent(45));
  manager.update(1 / 60);
  const pose = camera.quaternion.clone();
  const rigPosition = manager.rig.position.clone();
  manager.setPhoneSharing(true);

  assert.equal(manager.setPhoneVR(true), true);
  assert.equal(manager.mode, 'cardboard');
  assert.equal(manager.orientation.enabled, true);
  assert.ok(camera.quaternion.equals(pose));
  assert.ok(manager.rig.position.equals(rigPosition));
  assert.equal(manager.phoneSharing, false);
  assert.equal(renderer.pixelRatio, 1.25);
  assert.equal(manager.hud.root.visible, true);
  renderer.calls.length = 0;
  manager.render(scene, camera);
  const eyes = renderer.calls.filter(call => call[0] === 'render' && call[1] === scene);
  assert.equal(eyes.length, 2);
  assert.notEqual(eyes[0][2], eyes[1][2]);
  const before = camera.quaternion.clone();
  target.dispatch('deviceorientation', orientationEvent(90));
  manager.update(1 / 60);
  assert.ok(camera.quaternion.angleTo(before) > 0.001);

  manager.focusedHUD = 'exit';
  assert.equal(manager.setPhoneVR(false), true);
  assert.equal(manager.mode, 'phone');
  assert.equal(manager.hud.root.visible, false);
  assert.equal(manager.focusedHUD, null);
  assert.equal(manager.orientation.enabled, true);
  renderer.calls.length = 0;
  manager.render(scene, camera);
  assert.equal(renderer.calls.filter(call => call[0] === 'render').length, 1);
  assert.equal(renderer.calls.find(call => call[0] === 'render')[2], camera);
  // A restauração também funciona quando a sessão termina com a tela dividida ativa.
  manager.setPhoneVR(true);
  await manager.exit();
  assert.ok(camera.position.equals(originalPosition));
  assert.equal(camera.parent, scene);
  assert.equal(manager.hud.root.visible, false);
  assert.equal(manager.orientation.enabled, false);
  assert.equal(renderer.pixelRatio, 2);
  manager.dispose();
});

test('alternar VR respeita a disponibilidade de Cardboard', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { canUsePhone: true, canUseCardboard: false },
    },
  );
  await manager.enter('phone');
  assert.equal(manager.setPhoneVR(true), false);
  assert.equal(manager.mode, 'phone');
  assert.equal(manager.hud.root.visible, false);
  manager.dispose();
});

test('VRManager rejeita o modo celular quando os sensores não estão disponíveis', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { recommended: null, canUsePhone: false, canUseCardboard: true, canUseWebXR: false },
    },
  );
  await assert.rejects(manager.enter('phone'), /celular|sensores/i);
  assert.equal(manager.active, false);
  manager.dispose();
});

test('VRManager preserva uma câmera originalmente sem pai ao sair', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.position.set(2, 1.65, 3);
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { recommended: 'cardboard', canUseCardboard: true, canUseWebXR: false },
    },
  );
  await manager.enter('cardboard');
  await manager.exit();
  assert.equal(camera.parent, null);
  assert.equal(camera.position.x, 2);
  assert.equal(camera.position.y, 1.65);
  assert.equal(camera.position.z, 3);
  manager.dispose();
});

test('VRManager notifica a interface uma única vez ao sair do Cardboard', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  scene.add(camera);
  let exits = 0;
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { recommended: 'cardboard', canUseCardboard: true, canUseWebXR: false },
      onExit: () => exits++,
    },
  );
  await manager.enter('cardboard');
  await manager.exit();
  await manager.exit();
  assert.equal(exits, 1);
  manager.dispose();
});

test('VRManager rejeita WebXR quando o dispositivo não oferece sessão imersiva', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  scene.add(camera);
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { recommended: 'cardboard', canUseCardboard: true, canUseWebXR: false },
    },
  );
  await assert.rejects(manager.enter('webxr'), /WebXR/);
  assert.equal(manager.active, false);
  manager.dispose();
});

test('saída do VR restaura a transformação local da câmera sob um pai transformado', async () => {
  const scene = new Scene();
  const parent = new Scene();
  parent.position.set(5, 2, -3);
  parent.rotation.y = 0.8;
  scene.add(parent);
  const camera = new PerspectiveCamera(65, 2, 0.08, 100);
  camera.position.set(1, 1.65, 2);
  camera.rotation.set(0.12, 0.3, 0);
  parent.add(camera);
  const local = camera.position.clone();
  const quaternion = camera.quaternion.clone();
  const world = camera.getWorldPosition(new Vector3());
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target: createVREnv(),
      textureFactory: () => new Texture(),
      support: { canUseCardboard: true },
    },
  );
  await manager.enter('cardboard');
  assert.ok(camera.getWorldPosition(new Vector3()).distanceTo(world) < 1e-8);
  manager.rig.position.x += 2;
  await manager.exit();
  assert.equal(camera.parent, parent);
  assert.ok(camera.position.distanceTo(local) < 1e-8);
  assert.ok(camera.quaternion.angleTo(quaternion) < 1e-7);
  assert.ok(camera.getWorldPosition(new Vector3()).distanceTo(world) < 1e-8);
  manager.dispose();
});

test('menu VR permanece no mundo quando a cabeça gira e os painéis têm geometria por olho consistente', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  scene.add(camera);
  const hud = new VRHUD(camera, { textureFactory: () => new Texture() });
  hud.anchor(scene);
  hud.setVisible(true);
  const position = hud.root.getWorldPosition(new Vector3());
  camera.rotation.y = Math.PI / 3;
  scene.updateMatrixWorld(true);
  assert.ok(hud.root.getWorldPosition(new Vector3()).distanceTo(position) < 1e-8);
  assert.equal(hud.reticle.parent, camera);
  assert.ok(hud.reticle.position.length() >= 2);
  assert.equal(hud.status.isMesh, true);
  assert.equal(hud.status.isSprite, undefined);
  hud.dispose();
});

test('perder foco libera movimento VR sem exigir um keyup que o navegador pode não enviar', () => {
  const target = createEventTargetDouble();
  const input = new VRInput({ target });
  input.setActive(true);
  target.dispatch('keydown', { code: 'KeyW' });
  input.update();
  assert.equal(input.move.y, -1);
  target.dispatch('blur');
  assert.equal(input.keys.size, 0);
  assert.deepEqual(input.move, { x: 0, y: 0 });
  input.dispose();
});

test('cancelar entrada enquanto a permissão está pendente restaura câmera e não ativa VR depois', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  scene.add(camera);
  camera.position.set(1, 1.65, 3);
  const target = createVREnv();
  let grant;
  target.DeviceOrientationEvent.requestPermission = () =>
    new Promise(resolve => {
      grant = resolve;
    });
  const manager = new VRManager(
    { scene, camera, renderer: createVRRendererDouble(), config: { eyeHeight: 1.65 } },
    {
      target,
      textureFactory: () => new Texture(),
      support: { canUseCardboard: true },
    },
  );
  const entering = manager.enter('cardboard');
  await manager.exit();
  grant('granted');
  assert.equal(await entering, false);
  assert.equal(manager.active, false);
  assert.equal(manager.orientation.enabled, false);
  assert.equal(camera.parent, scene);
  assert.deepEqual(camera.position.toArray(), [1, 1.65, 3]);
  manager.dispose();
});

test('VR solicita tela cheia antes do bloqueio horizontal e libera apenas seus estados', async () => {
  const calls = [];
  const target = createVREnv();
  target.document = {
    addEventListener() {},
    removeEventListener() {},
    documentElement: {
      requestFullscreen: async () => {
        calls.push('fullscreen');
      },
    },
    exitFullscreen: async () => {
      calls.push('exitFullscreen');
    },
  };
  target.screen = {
    orientation: {
      lock: async () => {
        calls.push('landscape');
      },
      unlock: () => {
        calls.push('unlock');
      },
    },
  };
  const manager = new VRManager(
    {
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      renderer: createVRRendererDouble(),
      config: { eyeHeight: 1.65 },
    },
    {
      target,
      textureFactory: () => new Texture(),
      support: { canUseCardboard: true },
    },
  );
  await manager.enter('cardboard');
  assert.deepEqual(calls.slice(0, 2), ['fullscreen', 'landscape']);
  await manager.exit();
  assert.deepEqual(calls, ['fullscreen', 'landscape', 'unlock', 'exitFullscreen']);
  manager.dispose();
});

test('VRManager gerencia sessão WebXR e restaura a câmera quando o sistema encerra', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.position.set(1, 1.65, 2);
  scene.add(camera);
  camera.updateMatrixWorld(true);
  const savedPosition = camera.position.clone();
  const renderer = createVRRendererDouble();
  const sessionListeners = new Map();
  let requestedMode = null;
  let ended = false;
  const session = {
    addEventListener(type, listener) {
      sessionListeners.set(type, listener);
    },
    removeEventListener(type) {
      sessionListeners.delete(type);
    },
    async requestReferenceSpace() {
      return {};
    },
    updateRenderState() {},
    async end() {
      ended = true;
      sessionListeners.get('end')?.();
    },
  };
  const target = createVREnv({ cardboard: false });
  target.navigator.xr = {
    async requestSession(mode) {
      requestedMode = mode;
      return session;
    },
  };
  const manager = new VRManager(
    { scene, camera, renderer, config: { eyeHeight: 1.65 } },
    {
      target,
      textureFactory: () => new Texture(),
      support: { recommended: 'webxr', canUseCardboard: false, canUseWebXR: true },
    },
  );
  await manager.enter('webxr');
  assert.equal(requestedMode, 'immersive-vr');
  assert.equal(renderer.xr.enabled, true);
  assert.equal(renderer.xr.referenceSpaceType, 'local-floor');
  assert.equal(manager.active, true);
  assert.equal(manager.mode, 'webxr');
  sessionListeners.get('end')?.();
  assert.equal(manager.active, false);
  assert.equal(camera.parent, scene);
  assert.ok(camera.position.distanceTo(savedPosition) < 1e-6);
  await manager.exit();
  assert.equal(ended, false);
  manager.dispose();
});
