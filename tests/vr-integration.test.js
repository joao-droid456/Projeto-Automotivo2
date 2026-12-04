import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, FogExp2, PerspectiveCamera, Scene, Vector3 } from 'three';
import { graphicsPreset } from '../src/graphics/QualityPresets.js';
import { Engine } from '../src/core/Engine.js';
import { VRMovement } from '../src/vr/VRMovement.js';
import { DrivingSystem } from '../src/systems/DrivingSystem.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';
import { CollisionSystem } from '../src/core/CollisionSystem.js';

const config = {
  eyeHeight: 1.65,
  playerRadius: 0.3,
  walkSpeed: 3,
  runSpeed: 5,
  spawnYaw: 0,
  driving: { spawn: [0, 30], heading: 0 },
};

function movementRig({ gamepad = false } = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const rig = new Scene();
  rig.add(camera);
  const input = {
    move: { x: 0, y: 0 },
    keys: new Set(),
    hasExternalInput: () => gamepad || input.keys.size > 0,
  };
  const vr = { active: true, mode: 'cardboard', camera, rig, input };
  const engine = { scene, camera, collision: new CollisionSystem(), config, vr };
  return { movement: new VRMovement(engine), engine, rig, camera, input };
}

test('movimento VR usa a direção da cabeça e mantém a altura local da câmera', () => {
  const { movement, rig, camera, input } = movementRig();
  camera.position.set(0, config.eyeHeight, 0);
  camera.rotation.y = Math.PI / 2;
  input.keys.add('KeyW');
  input.move.x = 0;
  input.move.y = -1;
  for (let i = 0; i < 60; i++) movement.update(1 / 60);
  assert.ok(rig.position.x < -1.25 && rig.position.x > -1.55, `x ${rig.position.x}`);
  assert.ok(Math.abs(rig.position.z) < 0.001);
  assert.equal(camera.position.y, config.eyeHeight);
  assert.equal(camera.position.x, 0);
});

test('posição fixa no celular não se move sem teclado ou gamepad', () => {
  const { movement, rig, input } = movementRig();
  input.move.x = 1;
  movement.update(1);
  assert.equal(rig.position.length(), 0);
});

test('movimento VR respeita colisão e não atravessa paredes', () => {
  const { movement, engine, rig, input } = movementRig({ gamepad: true });
  engine.collision.addBox(0, 0, 4, 1, 'muro');
  input.move.x = 1;
  for (let i = 0; i < 120; i++) movement.update(1 / 60);
  assert.ok(rig.position.x < 1.7, `x ${rig.position.x}`);
});

test('modo celular seleciona o equipamento da mira a partir da posição mundial', () => {
  const { engine, rig, camera } = movementRig();
  rig.position.set(15, 0, 20);
  rig.rotation.y = Math.PI / 2;
  camera.position.y = config.eyeHeight;
  const item = {
    data: { id: 'equipamento' },
    anchor: new Vector3(13, config.eyeHeight, 20),
    setHighlight(enabled) {
      this.highlighted = enabled;
    },
  };
  engine.config = { ...config, interactionDistance: 4 };
  engine.registry = { items: new Map([[item.data.id, item]]) };
  const interaction = new InteractionSystem(engine);

  assert.equal(interaction.update(true), item);
  assert.equal(item.highlighted, true);

  engine.collision.addBox(14, 20, 0.25, 1, 'parede');
  assert.equal(interaction.update(true), null);
  assert.equal(item.highlighted, false);
});

test('direção VR entra no carro pela proximidade mundial e usa cockpit sem tremor', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const rig = new Scene();
  rig.position.set(config.driving.spawn[0], 0, config.driving.spawn[1] + 2);
  camera.position.set(0, config.eyeHeight, 0);
  rig.add(camera);
  scene.add(rig);
  const controls = {
    keys: new Set(),
    stick: { x: 0, y: 0 },
    clear() {},
  };
  const vr = {
    active: true,
    mode: 'cardboard',
    recenter() {},
    camera,
    rig,
    input: { keys: new Set(), move: { x: 0, y: 0 } },
  };
  const engine = {
    scene,
    camera,
    config,
    collision: new CollisionSystem(),
    controls,
    vr,
    outdoor: { layout: { spawn: config.driving.spawn, heading: 0 } },
  };
  const driving = new DrivingSystem(engine);
  assert.equal(driving.enter(), true);
  const initialQuaternion = camera.quaternion.clone();
  driving.shake = 1;
  vr.input.keys.add('KeyW');
  vr.input.move.y = -1;
  for (let i = 0; i < 90; i++) driving.update(1 / 60);
  assert.equal(vr.rig.position.x, driving.motion.x);
  assert.equal(vr.rig.position.z, driving.motion.z);
  assert.equal(vr.rig.rotation.y, driving.motion.heading);
  assert.deepEqual(camera.position.toArray(), [0.36, 1.42, 0.1]);
  assert.ok(camera.quaternion.equals(initialQuaternion));
  assert.ok(driving.motion.speedKmh > 20);

  const recentered = [];
  vr.mode = 'phone';
  vr.recenter = yaw => recentered.push(yaw);
  driving.exit();
  assert.equal(driving.placePlayerNearCar(), true);
  assert.equal(driving.enter(), true);
  assert.deepEqual(camera.position.toArray(), [0.36, 1.42, 0.1]);
  assert.ok(Number.isFinite(recentered[0]));
  assert.equal(recentered.length, 2);
});

test('o pátio aparece usando a posição mundial da câmera do celular', () => {
  const { engine: fixture, rig, camera } = movementRig();
  const outdoor = { root: {}, lights: { hemi: {}, sun: {} }, backdrop: {} };
  const engine = Object.assign(Object.create(Engine.prototype), fixture, {
    config: { width: 40, depth: 40, reconstruction: { gate: { x: 0, z: 20, width: 6 } } },
    world: { interior: {}, exterior: {}, lights: { hemi: {}, sun: {}, fill: {}, secondary: {} } },
    cameraWorldPosition: new Vector3(),
    graphics: graphicsPreset('medium'),
    outdoor,
  });
  engine.scene.background = new Color();
  engine.scene.fog = new FogExp2();
  camera.position.y = config.eyeHeight;
  engine.updateArea();
  assert.equal(outdoor.root.visible, false);
  rig.position.z = 18;
  engine.updateArea();
  assert.equal(engine.area, 'both');
  assert.equal(outdoor.root.visible, true);
  rig.position.z = 30;
  engine.updateArea();
  assert.equal(engine.area, 'outside');
  assert.equal(engine.inside, false);
  assert.equal(camera.far, engine.graphics.outdoorDistance);
  assert.equal(outdoor.root.visible, true);
});

test('Engine atualiza o VR antes da interação e não aplica os controles tradicionais', () => {
  const originalDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const calls = [];
  const renderer = {
    setAnimationLoop: callback => calls.push(['loop', callback]),
    render: () => calls.push(['render']),
  };
  const engine = Object.assign(Object.create(Engine.prototype), {
    disposed: false,
    renderer,
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    controls: { active: false, update: () => calls.push(['controls']) },
    driving: { active: false, update: () => calls.push(['driving']) },
    vr: {
      active: true,
      update: () => calls.push(['vr']),
      render: () => calls.push(['vr-render']),
    },
    vrMovement: { update: () => calls.push(['movement']) },
    world: { vehicle: { update() {} }, lifts: [] },
    registry: { items: new Map() },
    onFrame: () => calls.push(['frame']),
    updateArea() {},
    prepareReflections() {},
  });
  engine.start(() => calls.push(['frame']));
  engine.loop.tick(0);
  assert.deepEqual(
    calls.map(([name]) => name),
    ['loop', 'vr', 'movement', 'driving', 'frame', 'vr-render'],
  );
  engine.loop.stop();
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
});
