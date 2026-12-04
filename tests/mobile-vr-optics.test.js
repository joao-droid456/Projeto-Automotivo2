import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import {
  DEFAULT_VIEWER_PROFILE,
  normalizeViewerProfile,
  getEyeOptics,
  screenToEyeUV,
  loadViewerProfile,
  saveViewerProfile,
} from '../src/vr/ViewerProfile.js';
import { StereoRenderer } from '../src/vr/StereoRenderer.js';
import { DeviceOrientationController } from '../src/vr/DeviceOrientationController.js';
import { openViewerAlignment } from '../src/vr/ViewerSettings.js';
import { VRManager } from '../src/vr/VRManager.js';

const close = (actual, expected, epsilon = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} != ${expected}`);

test('perfil inválido ou armazenamento bloqueado preserva valores finitos e limites físicos', () => {
  const profile = normalizeViewerProfile({ ipd: Infinity, lensDistance: -1, screenWidth: 20, k1: NaN });
  assert.equal(profile.ipd, 0.064);
  assert.equal(profile.lensDistance, 0.03);
  assert.equal(profile.screenWidth, 0.18);
  assert.equal(profile.k1, 0);
  const blocked = {
    getItem() {
      throw new Error('bloqueado');
    },
    setItem() {
      throw new Error('bloqueado');
    },
  };
  assert.deepEqual(loadViewerProfile(blocked), DEFAULT_VIEWER_PROFILE);
  assert.equal(loadViewerProfile(blocked, null), null);
  assert.equal(saveViewerProfile(blocked, profile), false);
  let stored;
  const storage = {
    getItem: () => stored,
    setItem: (_, value) => {
      stored = value;
    },
  };
  assert.equal(saveViewerProfile(storage, profile), true);
  assert.deepEqual(loadViewerProfile(storage), profile);
});

test('o alinhamento ao vivo corrige a distância física na oficina e só salva ao confirmar na horizontal', t => {
  const previous = globalThis.document;
  const { Event } = globalThis;
  const slider = Object.assign(new EventTarget(), { setAttribute() {} });
  const form = Object.assign(new EventTarget(), { elements: { spacing: slider } });
  const skip = new EventTarget();
  const dialog = Object.assign(new EventTarget(), {
    clientWidth: 900, clientHeight: 400, setAttribute() {}, showModal() {}, close() {}, remove() {},
    querySelector: selector => (selector === 'form' ? form : skip),
  });
  globalThis.document = { body: { append() {} }, createElement: () => dialog };
  const stereo = new StereoRenderer({});
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
    stereo.dispose();
  });
  const saved = new Map();
  const vr = {
    active: true, stereo, input: { setActive(active) { this.active = active; } },
    storage: { setItem: (key, value) => saved.set(key, value), getItem: key => saved.get(key) },
    configureViewer: VRManager.prototype.configureViewer,
  };
  const camera = new PerspectiveCamera();
  const separationMm = () => {
    stereo.updateEyes(camera, 900, 400);
    const { leftCenter, rightCenter } = stereo.compositeMaterial.uniforms;
    return ((1 + rightCenter.value.x - leftCenter.value.x) / 2) * 150;
  };
  close(separationMm(), 80);
  for (const save of [false, true]) {
    let closed = 0;
    const dismiss = openViewerAlignment(vr, () => { closed++; });
    assert.equal(vr.input.active, false);
    slider.valueAsNumber = -150;
    slider.dispatchEvent(new Event('input'));
    close(separationMm(), 64);
    close(stereo.stereo.cameraL.position.distanceTo(stereo.stereo.cameraR.position), 0.064);
    assert.equal(saved.size, 0);
    dialog.clientHeight = 1000;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.equal(closed, 0);
    dialog.clientHeight = 400;
    if (save) form.dispatchEvent(new Event('submit', { cancelable: true }));
    else skip.dispatchEvent(new Event('click'));
    dismiss();
    assert.equal(closed, 1);
    assert.equal(vr.input.active, true);
    assert.equal(stereo.compositeMaterial.uniforms.calibration.value, false);
    close(separationMm(), save ? 64 : 80);
  }
  close(loadViewerProfile(vr.storage).screenWidth, 0.15);
});

test('a projeção e o compositor usam o mesmo eixo óptico em ambos os olhos', () => {
  const profile = normalizeViewerProfile({
    screenWidth: 0.135,
    lensSeparation: 0.061,
    lensCenterY: 0.46,
    k1: 0.34,
    k2: 0.12,
  });
  for (const [width, height] of [
    [844, 390],
    [1280, 720],
    [932, 430],
  ]) {
    for (const eye of ['left', 'right']) {
      const optics = getEyeOptics(profile, width, height, eye);
      const [left, right, bottom, top] = optics.tangents;
      const camera = new PerspectiveCamera();
      camera.projectionMatrix.makePerspective(-left * 0.1, right * 0.1, top * 0.1, -bottom * 0.1, 0.1, 100);
      const axis = new Vector3(0, 0, -10).project(camera);
      const uv = screenToEyeUV(optics, profile, ...optics.center);
      close(uv[0], (axis.x + 1) / 2);
      close(uv[1], (axis.y + 1) / 2);
      assert.ok(optics.center[0] > 0 && optics.center[0] < 1);
      assert.ok(optics.tangents.every(value => value > 0 && Number.isFinite(value)));
    }
  }
});

test('perfil neutro não distorce raios e os frusta dos olhos são espelhados', () => {
  const profile = normalizeViewerProfile({ maxFov: 55 });
  const left = getEyeOptics(profile, 844, 390, 'left');
  const right = getEyeOptics(profile, 844, 390, 'right');
  close(left.center[0] + right.center[0], 1);
  close(left.tangents[0], right.tangents[1]);
  close(left.tangents[2], right.tangents[2]);
  for (const u of [0, 0.2, 0.5, 0.8, 1]) {
    for (const v of [0, 0.3, 0.8, 1]) {
      const uv = screenToEyeUV(left, profile, u, v);
      close(uv[0], u);
      close(uv[1], v);
    }
  }
});

test('a disparidade diminui com a distância e não contém convergência artificial a 10 metros', () => {
  const renderer = new StereoRenderer({});
  const camera = new PerspectiveCamera(20, 9, 0.08, 100);
  renderer.updateEyes(camera, 844, 390);
  const left = renderer.stereo.cameraL;
  const right = renderer.stereo.cameraR;
  const disparity = distance => {
    const point = new Vector3(0, 0, -distance);
    const a = point.clone().project(left),
      b = point.clone().project(right);
    // Remove o deslocamento fixo dos centros ópticos: mede só a disparidade binocular.
    return a.x + left.projectionMatrix.elements[8] - (b.x + right.projectionMatrix.elements[8]);
  };
  close(disparity(1) / disparity(2), 2);
  close(disparity(2) / disparity(10), 5);
  assert.ok(disparity(10) > 0);
  const projection = left.projectionMatrix.clone();
  camera.fov = 110;
  camera.aspect = 0.1;
  camera.focus = 0.5;
  camera.zoom = 3;
  camera.updateProjectionMatrix();
  renderer.updateEyes(camera, 844, 390);
  assert.ok(left.projectionMatrix.equals(projection));
  renderer.dispose();
});

test('nenhum movimento é aplicado antes do sensor válido e o primeiro yaw é relativo à entrada', async () => {
  const camera = new PerspectiveCamera();
  const env = { DeviceOrientationEvent: function () {}, addEventListener() {}, removeEventListener() {} };
  const controller = new DeviceOrientationController(camera, { target: env });
  await controller.enable();
  const before = camera.quaternion.clone();
  controller.update(0.05);
  controller.onOrientation({ alpha: null, beta: null, gamma: null });
  controller.update(0.05);
  assert.equal(controller.hasReading, false);
  close(camera.quaternion.angleTo(before), 0);
  controller.onOrientation({ alpha: 155, beta: 90, gamma: 0 });
  controller.update(0);
  assert.equal(controller.hasReading, true);
  close(camera.quaternion.angleTo(before), 0);
  controller.onOrientation({ alpha: 165, beta: 90, gamma: 0 });
  controller.update(0.016);
  assert.ok(camera.quaternion.angleTo(before) > 0.01);
  controller.disable();
});

test('permissão iOS que resolve depois de cancelar não registra listeners', async () => {
  let resolvePermission;
  const EventType = function () {};
  EventType.requestPermission = () =>
    new Promise(resolve => {
      resolvePermission = resolve;
    });
  let registered = 0;
  const env = {
    DeviceOrientationEvent: EventType,
    addEventListener() {
      registered++;
    },
    removeEventListener() {},
  };
  const controller = new DeviceOrientationController(new PerspectiveCamera(), { target: env });
  const enabling = controller.enable();
  controller.disable();
  resolvePermission('granted');
  assert.equal(await enabling, false);
  assert.equal(controller.enabled, false);
  assert.equal(registered, 0);
});

test('o tamanho do mundo e o IPD não mudam quando a cabeça pertence a um rig transformado', () => {
  const renderer = new StereoRenderer({});
  const rig = new Scene();
  rig.position.set(20, 3, -9);
  rig.rotation.y = 1.2;
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.65, 0);
  rig.add(camera);
  renderer.updateEyes(camera, 844, 390);
  const left = renderer.stereo.cameraL.position,
    right = renderer.stereo.cameraR.position;
  close(left.distanceTo(right), 0.064);
  close(left.clone().add(right).multiplyScalar(0.5).distanceTo(camera.getWorldPosition(new Vector3())), 0);
  renderer.dispose();
});

test('DPR alto não recorta os olhos por multiplicar novamente o viewport físico', () => {
  let currentTarget = null;
  let activeViewport = [0, 0, 2532, 1170];
  const draws = [];
  const renderer = {
    autoClear: true,
    getPixelRatio: () => 3,
    getSize: target => target.set(844, 390),
    getDrawingBufferSize: target => target.set(2532, 1170),
    getViewport: target => target.set(0, 0, 844, 390),
    getScissor: target => target.set(0, 0, 844, 390),
    getScissorTest: () => false,
    setScissorTest() {},
    setScissor() {},
    clear() {},
    getRenderTarget: () => currentTarget,
    setRenderTarget: target => {
      currentTarget = target;
      activeViewport = target ? target.viewport.toArray() : [0, 0, 2532, 1170];
    },
    // Semântica de WebGLRenderer.setViewport: recebe pixels lógicos e aplica o DPR.
    setViewport: (x, y, width, height) => {
      activeViewport = [x, y, width, height].map(value => value * 3);
    },
    render: (scene, camera) => {
      draws.push({ scene, camera, target: currentTarget, viewport: [...activeViewport] });
    },
  };
  const stereo = new StereoRenderer(renderer);
  const scene = new Scene();
  stereo.render(scene, new PerspectiveCamera());
  const eyes = draws.filter(draw => draw.scene === scene);
  assert.equal(eyes.length, 2);
  assert.notEqual(eyes[0].target, eyes[1].target);
  for (const eye of eyes) {
    assert.deepEqual(eye.viewport, [0, 0, eye.target.width, eye.target.height]);
    assert.ok(eye.target.width * eye.target.height <= 1048576);
    assert.ok(Math.max(eye.target.width, eye.target.height) <= 1536);
  }
  assert.equal(currentTarget, null);
  assert.equal(renderer.getPixelRatio(), 3);
  assert.deepEqual(activeViewport, [0, 0, 2532, 1170]);
  stereo.dispose();
});
