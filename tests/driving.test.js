import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { VehicleMotion } from '../src/machines/VehicleMotion.js';
import { resolveWorkshopArea, insideWorkshop } from '../src/core/AreaZones.js';
import { createOutdoorArea } from '../src/world/OutdoorArea.js';
import { DrivingSystem } from '../src/systems/DrivingSystem.js';
import { CollisionSystem } from '../src/core/CollisionSystem.js';

const config = JSON.parse(readFileSync(new URL('../public/data/workshop.json', import.meta.url)));

test('restaurar quaternion após inspeção preserva o rumo completo ao dirigir', () => {
  const group = new THREE.Group();
  const expected = new THREE.Quaternion();
  for (const heading of [2, -2, 3, -3]) {
    expected.setFromEuler(new THREE.Euler(0, heading, 0));
    group.quaternion.copy(expected);
    DrivingSystem.prototype.applyPose.call({ car: { group }, motion: { x: 4, z: 8, heading } });
    assert.ok(group.quaternion.angleTo(expected) < 1e-7);
  }
});

function canvasDocument() {
  return {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        fillRect() {}, strokeRect() {}, fillText() {}, stroke() {},
        beginPath() {}, moveTo() {}, lineTo() {},
      }),
    }),
  };
}

function simulate(motion, seconds, input) {
  for (let i = 0; i < seconds * 60; i++) motion.step(1 / 60, input);
}

test('física arcade acelera, freia, engata ré e sustenta derrapagem com freio de mão', () => {
  const motion = new VehicleMotion({ position: [0, 0], heading: 0 });
  let maxDrift = 0;
  for (let i = 0; i < 480; i++) {
    motion.step(1 / 60, { throttle: 1 });
    assert.ok(Number.isFinite(motion.x) && Number.isFinite(motion.z));
    if (i > 5) assert.equal(motion.gear, 'D');
  }
  assert.ok(motion.speedKmh > 90, `velocidade ${motion.speedKmh}`);
  assert.ok(motion.z > 20);
  const heading = motion.heading;
  let sawDrift = false;
  for (let i = 0; i < 120; i++) {
    motion.step(1 / 60, { throttle: 1, steer: 1, handbrake: true });
    maxDrift = Math.max(maxDrift, Math.abs(motion.lateralSpeed));
    sawDrift = sawDrift || motion.drifting;
  }
  assert.ok(Math.abs(motion.heading - heading) > 0.4);
  assert.ok(maxDrift > 2.4, `escorregamento ${maxDrift}`);
  assert.ok(sawDrift);

  const reverse = new VehicleMotion({ position: [0, 0], heading: 0 });
  simulate(reverse, 1, { throttle: -1 });
  assert.equal(reverse.gear, 'R');
  assert.ok(reverse.z < -1);
  assert.equal(reverse.step(0, { throttle: 1 }), false);
  reverse.setPose(3, 4, 0);
  assert.deepEqual([reverse.x, reverse.z, reverse.vx, reverse.vz], [3, 4, 0, 0]);
});

test('aceleração progressiva com teto de 150 km/h', () => {
  const motion = new VehicleMotion({ position: [0, 0], heading: 0 });
  let zeroTo100 = null, fastest = 0;
  for (let i = 0; i < 60 * 30; i++) {
    motion.step(1 / 60, { throttle: 1 });
    fastest = Math.max(fastest, motion.speedKmh);
    if (zeroTo100 === null && motion.speedKmh >= 100) zeroTo100 = (i + 1) / 60;
  }
  assert.ok(zeroTo100 !== null && zeroTo100 > 5, `0-100 rápido demais: ${zeroTo100}`);
  assert.ok(fastest <= 150.4, `ultrapassou o teto: ${fastest}`);
  assert.ok(motion.speedKmh > 149, `não alcançou o teto: ${motion.speedKmh}`);
});

test('esterço vira para o lado da tecla: D à direita, A à esquerda', () => {
  const right = new VehicleMotion({ position: [0, 0], heading: 0 });
  simulate(right, 1.5, { throttle: 1, steer: 1 });
  assert.ok(right.heading < -0.2, `heading D ${right.heading}`);
  assert.ok(right.x < 0, `x D ${right.x}`);
  const left = new VehicleMotion({ position: [0, 0], heading: 0 });
  simulate(left, 1.5, { throttle: 1, steer: -1 });
  assert.ok(left.heading > 0.2, `heading A ${left.heading}`);
  assert.ok(left.x > 0, `x A ${left.x}`);
});

test('o esterço ganha resposta na saída e abre o raio da curva em alta velocidade', () => {
  const dt = 1 / 60;
  function rate(kmh, handbrake = false) {
    const motion = new VehicleMotion();
    motion.vz = kmh / 3.6;
    motion.steer = 1;
    motion.step(dt, { steer: 1, handbrake });
    return -motion.heading / dt;
  }
  assert.ok(rate(3) < rate(12));
  assert.ok(rate(12) < rate(24));
  const fullSpeedRate = rate(150);
  for (const kmh of [35, 50, 70, 110, 150]) {
    const speed = kmh / 3.6;
    assert.ok(speed * rate(kmh) < 18, `aceleração lateral sem freio de mão a ${kmh} km/h`);
    assert.ok(speed * rate(kmh, true) < 21, `aceleração lateral na derrapagem a ${kmh} km/h`);
  }
  const cornerSpeed = 50 / 3.6;
  assert.ok(cornerSpeed / rate(50) <= 12, 'raio de curva compatível com a parte fechada da pista');
  assert.ok((150 / 3.6) * fullSpeedRate < 8.1);
  assert.ok((150 / 3.6) * rate(150, true) < 11.1);
  assert.ok(rate(70) < rate(35));
  assert.ok(fullSpeedRate < rate(70));
  assert.ok(rate(70, true) > rate(70));
});

test('esterço responde em manobras e retorna progressivamente ao centro', () => {
  const motion = new VehicleMotion();
  const dt = 1 / 60;
  motion.vz = 12 / 3.6;
  motion.step(dt, { steer: 1 });
  assert.ok(motion.steer > 0 && motion.steer < 1);
  const firstTurn = -motion.heading;
  motion.step(dt, { steer: 1 });
  assert.ok(-motion.heading - firstTurn > firstTurn);
  simulate(motion, 0.5, { steer: 1 });
  const before = motion.heading;
  motion.step(dt, { steer: 1 });
  const turningRadius = (motion.speed * dt) / (before - motion.heading);
  assert.ok(turningRadius < 4, `raio de manobra: ${turningRadius} m`);
  const steerBeforeRelease = motion.steer;
  motion.step(dt, { steer: 0 });
  assert.ok(motion.steer > 0 && motion.steer < steerBeforeRelease);
  simulate(motion, 0.5, { steer: 0 });
  assert.ok(motion.steer < 0.02);
});

test('o carro parado conserva o rumo e o esterço inverte na ré', () => {
  const motion = new VehicleMotion();
  motion.vx = 1;
  simulate(motion, 1, { steer: 1 });
  assert.equal(motion.heading, 0);
  assert.equal(motion.longitudinalSpeed, 0);

  motion.setPose(0, 0, 0);
  motion.vz = -12 / 3.6;
  motion.step(1 / 60, { steer: 1 });
  assert.ok(motion.heading > 0);
});

test('culling resolve interior, faixa do portão e pátio', () => {
  const p = (x, z) => new THREE.Vector3(x, 1.65, z);
  assert.equal(insideWorkshop(p(0, 0), config), true);
  assert.equal(insideWorkshop(p(0, config.depth / 2 + 0.1), config), false);
  const inside = resolveWorkshopArea(p(0, 0), p(0, 0), false, config);
  assert.deepEqual(inside, { area: 'inside', inside: true });
  const doorway = resolveWorkshopArea(p(config.reconstruction.gate.x, config.reconstruction.gate.z - 2), p(0, 0), false, config);
  assert.equal(doorway.area, 'both');
  const outside = resolveWorkshopArea(
    p(config.driving.spawn[0], config.driving.spawn[1]),
    p(config.driving.spawn[0], config.driving.spawn[1]),
    false,
    config,
  );
  assert.deepEqual(outside, { area: 'outside', inside: false });
  // Ao dirigir, a área segue o carro mesmo quando a câmera está no limite.
  const driving = resolveWorkshopArea(p(0, 25), p(0, 0), true, config);
  assert.deepEqual(driving, { area: 'inside', inside: false });
});

test('pátio externo cria pista, vegetação e cerca com vão no portão', () => {
  const original = globalThis.document;
  globalThis.document = canvasDocument();
  const instances = (root, name) => root.children.filter(o => o.name === name).reduce((total, o) => total + o.count, 0);
  try {
    const scene = new THREE.Scene();
    const collision = new CollisionSystem(config.playerRadius);
    const outdoor = createOutdoorArea(scene, collision, config);
    assert.equal(scene.children.includes(outdoor.root), true);
    assert.ok(outdoor.root.getObjectByName('pista asfáltica'));
    // Nem o asfalto nem props do pátio podem invadir a planta do galpão.
    const trackBox = new THREE.Box3().setFromObject(outdoor.root.getObjectByName('pista asfáltica'));
    assert.ok(trackBox.min.z > config.depth / 2 + 1, `pista invade a oficina em z=${trackBox.min.z}`);
    const footprint = new THREE.Box3(
      new THREE.Vector3(-config.width / 2, -1, -config.depth / 2),
      new THREE.Vector3(config.width / 2, 10, config.depth / 2),
    );
    const instanceMatrix = new THREE.Matrix4(), instancePosition = new THREE.Vector3();
    for (const group of [outdoor.root, outdoor.backdrop]) group.traverse(o => {
      if (!o.isInstancedMesh) return;
      for (let i = 0; i < o.count; i++) {
        instancePosition.setFromMatrixPosition(o.getMatrixAt(i, instanceMatrix)).applyMatrix4(o.matrixWorld);
        assert.equal(footprint.containsPoint(instancePosition), false, `${o.name} dentro da oficina`);
      }
    });
    assert.ok(instances(outdoor.root, 'árvores do pátio') > 20);
    assert.ok(instances(outdoor.root, 'arbustos') > 50);
    const treeChunks = outdoor.root.children.filter(o => o.name === 'árvores do pátio');
    assert.ok(treeChunks.length > 1, 'vegetação dividida em células espaciais para culling');
    for (const chunk of treeChunks) assert.ok(chunk.boundingSphere.radius < 40, `esfera ${chunk.boundingSphere.radius}`);
    assert.ok(outdoor.backdrop.getObjectByName('linha de árvores distante'));
    assert.deepEqual(outdoor.layout.spawn, config.driving.spawn);
    assert.equal(outdoor.layout.heading, config.driving.heading);
    assert.equal(collision.blocked(config.driving.spawn[0], config.driving.spawn[1]), false);
    assert.equal(collision.blocked(config.reconstruction.gate.x, config.reconstruction.gate.z), false);
    assert.equal(collision.blocked(0, config.depth / 2 + 1), true);
    // A placa é alta: o carro passa por baixo e só os montantes bloqueiam.
    assert.equal(collision.blocked(8, 38.5), false);
    assert.equal(collision.blocked(8 - 2.2, 38.55), true);
    assert.equal(collision.blocked(8 + 2.2, 38.55), true);
    const underSign = new THREE.Vector3(8, 0, 36);
    assert.equal(collision.move(underSign, 0, 5, 1.15), false, 'carro deveria passar sob a placa');
    assert.ok(underSign.z > 40);
    assert.equal(outdoor.lights.hemi.isHemisphereLight, true);
    assert.equal(outdoor.lights.sun.isDirectionalLight, true);
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});

test('fumaça da derrapagem se dissipa ao parar e pode ser desligada sem perder as marcas', () => {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const camera = new THREE.PerspectiveCamera();
  const controls = {
    keys: new Set(), stick: { x: 0, y: 0 }, active: true, yaw: 0, pitch: 0,
    clear() { this.keys.clear(); this.stick.x = this.stick.y = 0; },
    applyRotation() {},
  };
  const engine = {
    scene, camera, collision, controls, config,
    outdoor: { layout: { spawn: config.driving.spawn, heading: config.driving.heading } },
  };
  const driving = new DrivingSystem(engine);
  camera.position.set(config.driving.spawn[0], config.eyeHeight, config.driving.spawn[1] + 2);
  assert.equal(driving.enter(), true);
  controls.keys.add('KeyW');
  for (let i = 0; i < 300; i++) driving.update(1 / 60);
  assert.equal(driving.smoke.live, 0);
  controls.keys.add('KeyD');
  controls.keys.add('Space');
  let peak = 0;
  for (let i = 0; i < 90; i++) {
    driving.update(1 / 60);
    peak = Math.max(peak, driving.smoke.live);
  }
  assert.ok(peak > 0, 'nenhuma fumaça emitida');
  assert.equal(driving.smoke.mesh.visible, true);
  assert.ok([...driving.smoke.opacities.array].some(value => value > 0));
  assert.equal(driving.smoke.mesh.count, driving.smoke.particles.length);
  driving.setSmokeDensity(0);
  const markIndex = driving.marks.index;
  for (let i = 0; i < 20; i++) driving.update(1 / 60);
  assert.equal(driving.smoke.live, 0);
  assert.equal(driving.smoke.mesh.visible, false);
  assert.notEqual(driving.marks.index, markIndex);
  driving.setSmokeDensity(1);
  driving.update(1 / 60);
  assert.ok(driving.smoke.live > 0);
  controls.keys.clear();
  assert.equal(driving.exit(), true);
  for (let i = 0; i < 180; i++) driving.update(1 / 60);
  assert.equal(driving.smoke.live, 0);
  assert.equal(driving.smoke.mesh.visible, false);
  driving.reset();
  assert.equal(driving.smoke.live, 0);
});

test('carro dirigível entra, acelera, freia e devolve o jogador ao sair', () => {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const camera = new THREE.PerspectiveCamera();
  const controls = {
    keys: new Set(), stick: { x: 0, y: 0 }, active: true, yaw: 0, pitch: 0,
    clear() { this.keys.clear(); this.stick.x = this.stick.y = 0; },
    applyRotation() {},
  };
  const engine = {
    scene, camera, collision, controls, config,
    outdoor: { layout: { spawn: config.driving.spawn, heading: config.driving.heading } },
  };
  const driving = new DrivingSystem(engine);
  camera.position.set(config.driving.spawn[0], config.eyeHeight, config.driving.spawn[1] + 2);
  assert.equal(driving.enter(), true);
  assert.equal(driving.active, true);
  assert.equal(driving.colliders.every(box => box.enabled === false), true);
  const startX = driving.motion.x, startZ = driving.motion.z;
  controls.keys.add('KeyW');
  for (let i = 0; i < 90; i++) driving.update(1 / 60);
  assert.ok(Math.hypot(driving.motion.x - startX, driving.motion.z - startZ) > 3);
  assert.ok(driving.motion.speedKmh > 20);
  assert.ok(driving.car.group.position.x > startX);
  controls.keys.clear();
  assert.equal(driving.exit(), true);
  assert.equal(driving.active, false);
  assert.equal(driving.colliders.every(box => box.enabled === true), true);
  assert.equal(camera.position.y, config.eyeHeight);
  assert.ok(driving.car.group.position.equals(new THREE.Vector3(driving.motion.x, 0, driving.motion.z)));
  driving.reset();
  assert.deepEqual([driving.motion.x, driving.motion.z], config.driving.spawn);
});

function drivingRig() {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const camera = new THREE.PerspectiveCamera();
  const controls = {
    keys: new Set(), stick: { x: 0, y: 0 }, active: true, yaw: 0, pitch: 0,
    clear() { this.keys.clear(); this.stick.x = this.stick.y = 0; },
    applyRotation() {},
  };
  const engine = {
    scene, camera, collision, controls, config,
    outdoor: { layout: { spawn: config.driving.spawn, heading: config.driving.heading } },
  };
  const driving = new DrivingSystem(engine);
  camera.position.set(config.driving.spawn[0], config.eyeHeight, config.driving.spawn[1]);
  return { driving, controls, collision, camera };
}

test('A e D respondem a toques curtos, soltam o esterço e invertem a curva rapidamente', () => {
  const { driving, controls } = drivingRig();
  const dt = 1 / 60;
  assert.equal(driving.enter(), true);
  const heading = driving.motion.heading;
  driving.motion.vx = 35 / 3.6;

  controls.keys.add('KeyD');
  driving.update(dt);
  assert.ok(driving.motion.steer > 0 && driving.motion.steer < 0.4);
  for (let frame = 1; frame < 6; frame++) driving.update(dt);
  assert.ok(heading - driving.motion.heading > THREE.MathUtils.degToRad(2.3));

  controls.keys.delete('KeyD');
  for (let frame = 0; frame < 6; frame++) driving.update(dt);
  assert.ok(driving.motion.steer > 0 && driving.motion.steer < 0.15);

  controls.keys.add('KeyD');
  for (let frame = 0; frame < 30; frame++) driving.update(dt);
  controls.keys.delete('KeyD');
  controls.keys.add('KeyA');
  for (let frame = 0; frame < 2; frame++) driving.update(dt);
  const before = driving.motion.heading;
  driving.update(dt);
  assert.ok(driving.motion.heading > before);
});

for (const [key, direction] of [['KeyA', 1], ['KeyD', -1]]) {
  test(`${key} sustentada fecha uma curva de aproximadamente 90° a partir de 50 km/h`, () => {
    const { driving, controls } = drivingRig();
    assert.equal(driving.enter(), true);
    const heading = driving.motion.heading;
    driving.motion.vx = 50 / 3.6;
    controls.keys.add(key);
    for (let frame = 0; frame < 78; frame++) driving.update(1 / 60);
    const turn = (driving.motion.heading - heading) * direction;
    assert.ok(turn >= THREE.MathUtils.degToRad(80), `curva de ${THREE.MathUtils.radToDeg(turn)}°`);
    assert.ok(turn <= THREE.MathUtils.degToRad(110));
    assert.ok(driving.motion.speedKmh > 40);
    assert.equal(driving.motion.drifting, false);
  });
}

test('batida em alta velocidade amassa o carro e o reparo restaura seu desempenho', () => {
  const { driving, controls, collision } = drivingRig();
  const [sx, sz] = config.driving.spawn;
  collision.addBox(sx + 30, sz, 6, 6, 'muro de teste');
  driving.motion.maxSpeed = 60 / 3.6;
  assert.equal(driving.enter(), true);
  let impact = 0;
  driving.onCrash = (damage, kmh) => { impact = kmh; };
  controls.keys.add('KeyW');
  let hit = false;
  for (let i = 0; i < 60 * 8 && !hit; i++) {
    driving.update(1 / 60);
    hit = driving.needsRepair;
  }
  controls.keys.clear();
  assert.ok(hit, 'o carro não colidiu com o muro');
  assert.ok(impact >= 25, `impacto a ${impact} km/h`);
  assert.equal(driving.flatWheelId, undefined);
  assert.ok(driving.damage > 0.25);
  assert.equal(driving.car.damage, driving.damage);
  const dents = driving.car.dentPool.filter(lump => lump.visible);
  assert.ok(dents.length >= 2);
  for (const lump of dents) {
    assert.ok(Math.abs(lump.userData.point.x) <= 2.03);
    assert.ok(Math.abs(lump.userData.point.z) <= 0.87);
    assert.ok(lump.position.distanceTo(lump.userData.point) < 0.55);
    assert.ok(lump.position.y >= 0.33 && lump.position.y <= 1.11);
  }
  assert.equal(driving.needsRepair, true);
  assert.equal(driving.car.repairZone(), 'front');
  const component = driving.car.components.find(item => item.state !== 'new');
  assert.ok(component, 'a batida danifica uma peça de reposição');
  assert.equal(component.zone, 'front');
  const point = new THREE.Vector3(), normal = new THREE.Vector3();
  assert.equal(driving.car.repairFocus(point, normal), 'front');
  assert.ok(Math.abs(normal.length() - 1) < 0.01);
  assert.ok(point.distanceTo(driving.car.group.position) < 3.2);
  assert.equal(driving.repair(), false, 'sem o serviço guiado o reparo não conclui');
  assert.equal(driving.exit(), true);
  for (const dent of dents) {
    assert.equal(driving.car.repairDent(dent), 'reduced');
    assert.equal(driving.car.repairDent(dent), 'complete');
  }
  assert.equal(driving.car.dentCount(), 0);
  assert.equal(driving.repair(), false, 'a peça danificada ainda impede a liberação');
  driving.car.replaceHeadlight(component);
  assert.equal(component.state, 'new');
  let repairs = 0;
  driving.onRepair = () => { repairs++; };
  assert.equal(driving.repair(), true);
  assert.equal(repairs, 1);
  assert.equal(driving.damage, 0);
  assert.equal(driving.car.damage, 0);
  assert.equal(driving.needsRepair, false);
  assert.equal(driving.car.dentCount(), 0);
  assert.equal(component.state, 'new', 'a peça nova permanece instalada');
  assert.equal(driving.motion.maxSpeed, driving.baseMaxSpeed);
  assert.equal(driving.repair(), false);
  driving.reset();
  assert.equal(driving.car.components.length, 0);
});

test('batida acima de 70 km/h fura a roda atingida e bloqueia a condução até a troca', () => {
  const exactLimit = drivingRig().driving;
  exactLimit.crash(70 / 3.6, 1, 0);
  assert.equal(exactLimit.flatWheelId, undefined);

  const { driving, controls, collision } = drivingRig();
  const [sx, sz] = config.driving.spawn;
  collision.addBox(sx + 85, sz, 6, 6, 'muro de teste');
  let impact = 0;
  driving.onCrash = (_, kmh) => { impact = kmh; };
  assert.equal(driving.enter(), true);
  controls.keys.add('KeyW');
  for (let frame = 0; frame < 600 && !impact; frame++) driving.update(1 / 60);
  assert.ok(impact > 70, `impacto a ${impact} km/h`);
  const wheelId = driving.flatWheelId;
  assert.match(wheelId, /^front-wheel-/);
  const tire = driving.car.vehicle.wheelStations.get(wheelId).wheel.children.find(mesh => mesh.userData.inspectionPart === 'tire');
  assert.ok(tire.scale.y < 1);
  assert.equal(driving.motion.speed, 0);
  const stoppedAt = driving.motion.x;
  for (let frame = 0; frame < 60; frame++) driving.update(1 / 60);
  assert.equal(driving.motion.x, stoppedAt);
  assert.equal(driving.punctureInspection(), null);

  assert.equal(driving.exit(), true);
  assert.equal(driving.enter(), false);
  const { wheelReplacement } = driving.punctureInspection();
  wheelReplacement.showSpare();
  assert.equal(tire.scale.y, 1);
  assert.equal(driving.flatWheelId, wheelId);
  wheelReplacement.restore();
  assert.ok(tire.scale.y < 1);
  assert.equal(driving.repair(), false);
  assert.equal(wheelReplacement.complete(), true);
  assert.equal(driving.flatWheelId, undefined);
  assert.equal(tire.scale.y, 1);
  assert.equal(driving.needsRepair, true, 'trocar o pneu não resolve a funilaria');

  driving.crash(71 / 3.6, -1, 0);
  assert.match(driving.flatWheelId, /^rear-wheel-/);
  driving.reset();
  assert.equal(driving.flatWheelId, undefined);
});

for (const [side, impactZ] of [['left', -0.2], ['right', 0.2]]) {
  test(`após trocar o pneu dianteiro (${side}) a roda retoma a rolagem a partir da posição montada`, () => {
    const { driving, controls } = drivingRig();
    const dt = 1 / 60;
    assert.equal(driving.enter(), true);
    controls.keys.add('KeyW');
    for (let frame = 0; frame < 90; frame++) driving.update(dt);
    driving.crash(80 / 3.6, Math.sqrt(1 - impactZ ** 2), impactZ);
    assert.equal(driving.flatWheelId, `front-wheel-${side}`);
    const wheel = driving.car.vehicle.wheelStations.get(driving.flatWheelId).wheel;
    assert.equal(driving.exit(), true);
    const { wheelReplacement } = driving.punctureInspection();
    const mounted = wheel.quaternion.clone();
    wheelReplacement.showSpare();
    assert.equal(wheelReplacement.complete(), true);
    // A manutenção restaura a orientação local da roda pelo quaternion.
    wheel.quaternion.copy(mounted);
    wheelReplacement.restore();
    assert.equal(driving.enter(), true);
    const { x, z, heading } = driving.motion;
    for (let frame = 0; frame < 60; frame++) driving.update(dt);
    assert.ok(wheel.quaternion.angleTo(mounted) < 1e-6);
    assert.deepEqual([driving.motion.x, driving.motion.z, driving.motion.heading], [x, z, heading]);
    controls.keys.add('KeyW');
    driving.update(dt);
    const expectedRoll = driving.motion.longitudinalSpeed * dt / 0.395;
    assert.ok(Math.abs(wheel.quaternion.angleTo(mounted) - expectedRoll) < 1e-6);
    for (let frame = 0; frame < 120; frame++) driving.update(dt);
    assert.equal(driving.motion.heading, heading);
    assert.ok(driving.motion.x > x + 5);
  });
}

test('a câmera se aproxima após furar o pneu, responde ao mouse e fica perto do carro', () => {
  const { driving, controls, camera } = drivingRig();
  assert.equal(driving.enter(), true);
  driving.motion.vx = 100 / 3.6;
  driving.motion.syncAxes();
  driving.updateCamera(0, true);
  const before = camera.position.distanceTo(driving.car.group.position);
  driving.crash(80 / 3.6, 1, 0);
  for (let i = 0; i < 60; i++) driving.update(1 / 60);
  const stoppedView = camera.position.clone();
  assert.ok(camera.position.distanceTo(driving.car.group.position) < before);
  assert.ok(Math.hypot(camera.position.x - driving.motion.x, camera.position.z - driving.motion.z) < 3.81);

  controls.onLook(0.8, 0);
  for (let i = 0; i < 60; i++) driving.update(1 / 60);
  assert.ok(camera.position.distanceTo(stoppedView) > 1);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).dot(
    driving.car.group.position.clone().sub(camera.position).normalize(),
  ) > 0.9);
  assert.equal(driving.exit(), true);
  assert.equal(driving.isNearby(), true);
  assert.equal(controls.onLook, undefined);
});

test('acelerar e esterçar contra um obstáculo não gira o carro no lugar', () => {
  const { driving, controls, collision } = drivingRig();
  const [x, z] = config.driving.spawn;
  collision.addBox(x + 2.26, z, 0.02, 8, 'muro frontal');
  for (const side of [-1, 1]) collision.addBox(x, z + side * 0.96, 8, 0.02, 'muro lateral');
  assert.equal(driving.enter(), true);
  const initial = driving.motion.heading;
  controls.keys.add('KeyW').add('KeyD');
  for (let i = 0; i < 180; i++) driving.update(1 / 60);
  assert.ok(Math.abs(driving.motion.heading - initial) < 0.02);
  assert.ok(Math.hypot(driving.motion.x - x, driving.motion.z - z) < 0.02);
});

test('escorregar ao longo do muro com o para-choque preso não produz giro', () => {
  const { driving, controls, collision } = drivingRig();
  const [x, z] = config.driving.spawn;
  collision.addBox(x + 2.26, z, 0.02, 12, 'muro frontal');
  assert.equal(driving.enter(), true);
  const heading = driving.motion.heading;
  driving.motion.vx = 4;
  driving.motion.vz = 6;
  driving.motion.steer = 1;
  controls.keys.add('KeyW').add('KeyD');
  driving.update(1 / 60);
  assert.equal(driving.motion.x, x);
  assert.ok(driving.motion.z > z + 0.04);
  assert.equal(driving.motion.vx, 0);
  assert.equal(driving.motion.heading, heading);
  for (let i = 0; i < 60; i++) driving.update(1 / 60);
  assert.equal(driving.motion.heading, heading);
});

test('raspão em alta velocidade conserva o movimento ao longo do muro', () => {
  const { driving, collision } = drivingRig();
  const [x, z] = config.driving.spawn;
  collision.addBox(x + 2, z + 0.97, 12, 0.02, 'muro lateral');
  assert.equal(driving.enter(), true);
  driving.motion.vx = 35;
  driving.motion.vz = 3;
  driving.update(1 / 60);
  assert.equal(driving.motion.z, z);
  assert.ok(driving.motion.x > x + 0.5);
  assert.ok(driving.motion.vx > 34);
  assert.equal(driving.motion.vz, 0);
  assert.equal(driving.needsRepair, false);
});

test('rodas acompanham a direção do carro e a carroceria inclina quando há curva', () => {
  const { driving } = drivingRig();
  const { car } = driving;
  car.update(1 / 60, { speed: 20, steer: 0.8 });
  assert.equal(car.body.rotation.z, 0);
  for (const { wheel, baseYaw, front } of car.wheels) {
    assert.equal(Math.sign(wheel.rotation.z), Math.sign(wheel.position.z));
    if (front) assert.ok(wheel.rotation.y < baseYaw);
    else assert.equal(wheel.rotation.y, baseYaw);
  }
  car.update(1 / 60, { speed: 20, steer: 0.8, turnAcceleration: 4 });
  assert.ok(car.body.rotation.z < 0);
});

test('a câmera para antes do muro e o jogador não é teletransportado se não houver saída', () => {
  const { driving, camera, collision } = drivingRig();
  assert.equal(driving.enter(), true);
  const [x, z] = config.driving.spawn;
  collision.addBox(x - 3.1, z, 0.2, 8, 'muro atrás da câmera');
  driving.updateCamera(0, true);
  assert.ok(camera.position.x > x - 2.8);
  const before = camera.position.clone();

  collision.addBox(x, z, 10, 10, 'saídas bloqueadas');
  assert.equal(driving.exit(), false);
  assert.equal(driving.active, true);
  assert.ok(camera.position.equals(before));
});

test('pista livre em alta velocidade não causa dano fantasma', () => {
  const { driving, controls } = drivingRig();
  assert.equal(driving.enter(), true);
  controls.keys.add('KeyW');
  for (let i = 0; i < 60 * 20; i++) driving.update(1 / 60);
  assert.ok(driving.motion.speedKmh > 120, `velocidade ${driving.motion.speedKmh}`);
  assert.equal(driving.damage, 0);
  assert.equal(driving.needsRepair, false);
});

test('toque leve não amassa e dano grave limita a velocidade até o reparo', () => {
  const { driving, controls, collision } = drivingRig();
  const [sx, sz] = config.driving.spawn;
  collision.addBox(sx + 6.6, sz, 6, 6, 'muro próximo');
  assert.equal(driving.enter(), true);
  controls.keys.add('KeyW');
  for (let i = 0; i < 180; i++) driving.update(1 / 60);
  controls.keys.clear();
  assert.equal(driving.damage, 0);
  assert.equal(driving.car.dentPool.some(lump => lump.visible), false);

  driving.crash(30, 1, 0);
  driving.crash(30, 1, 0);
  driving.crash(30, 1, 0);
  assert.equal(driving.damage, 1);
  assert.ok(Math.abs(driving.motion.maxSpeed * 3.6 - 55) < 0.6);
  assert.ok(driving.car.dentPool.filter(lump => lump.visible).length <= 18);
  driving.reset();
  assert.equal(driving.damage, 0);
  assert.equal(driving.motion.maxSpeed, driving.baseMaxSpeed);
  assert.equal(driving.car.dentPool.some(lump => lump.visible), false);
});

test('limite de velocidade do dano respeita o teto do veículo', () => {
  const motion = new VehicleMotion({ position: [0, 0], heading: 0 });
  motion.maxSpeed = 55 / 3.6;
  simulate(motion, 25, { throttle: 1 });
  assert.ok(motion.speedKmh <= 55.4, `limite ignorado: ${motion.speedKmh}`);
  motion.maxSpeed = 150;
  simulate(motion, 25, { throttle: 1 });
  assert.ok(motion.speedKmh > 140);
});

test('colisão do carro vira com o rumo e o para-choque encosta no obstáculo', () => {
  const { driving, collision, controls } = drivingRig();
  const [sx, sz] = config.driving.spawn;
  // Rumo inicial π/2: comprimento no eixo X, largura estreita no eixo Z.
  assert.equal(driving.colliders.length, 3);
  assert.equal(collision.blocked(sx + 2.1, sz), true, 'frente do carro é sólida');
  assert.equal(collision.blocked(sx, sz + 1.4), false, 'flanco não pode inflar como o círculo antigo');
  driving.motion.setPose(sx, sz, 0);
  driving.updateCollider();
  assert.equal(collision.blocked(sx, sz + 2.1), true, 'girar o carro gira a caixa');
  assert.equal(collision.blocked(sx + 1.4, sz), false);
  driving.motion.setPose(sx, sz, config.driving.heading);
  driving.updateCollider();

  const wallX = sx + 10, wallEdge = wallX - 3;
  collision.addBox(wallX, sz, 6, 6, 'muro frontal');
  assert.equal(driving.enter(), true);
  controls.keys.add('KeyW');
  for (let i = 0; i < 60 * 4; i++) driving.update(1 / 60);
  controls.keys.clear();
  const nose = driving.motion.x + 2.25;
  assert.ok(nose <= wallEdge + 1e-6, `para-choque atravessou o muro em ${(nose - wallEdge).toFixed(2)} m`);
  assert.ok(nose > wallEdge - 0.5, 'para-choque parou longe demais do muro');
});
