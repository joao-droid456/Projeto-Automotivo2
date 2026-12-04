import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CarRepairTool } from '../src/systems/CarRepairTool.js';
import { DrivableCar } from '../src/objects/DrivableCar.js';
import { GuidedCarRepair } from '../src/education/GuidedCarRepair.js';

function repairRig() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.08, 100);
  const car = new DrivableCar();
  scene.add(car.group);
  const messages = [];
  const driving = {
    active: false,
    car,
    repairs: 0,
    get needsRepair() {
      return car.needsRepair;
    },
    repair() {
      this.repairs += 1;
      car.settleRepair();
      return true;
    },
  };
  const engine = {
    scene,
    camera,
    driving,
    renderer: { domElement: { addEventListener() {} } },
    controls: { pitch: 0, applyRotation() {} },
  };
  const tool = new CarRepairTool(engine);
  tool.onMessage = message => messages.push(message);
  return { tool, driving, car, camera, scene, messages };
}

function aimAt(camera, car, point) {
  car.group.updateMatrixWorld(true);
  const target = point.isObject3D ? point.getWorldPosition(new THREE.Vector3()) : point;
  camera.position.set(target.x, target.y + 0.75, target.z + 2.3);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

function swingOnce(tool) {
  tool.strike();
  for (let frame = 0; frame < 60 && tool.swinging; frame++) tool.update(1 / 60, true);
  return tool.swinging;
}

test('os fixadores exigem dois pontos distintos e as etapas do farol mant?m a ordem', () => {
  const car = new DrivableCar();
  const left = car.damagePart('front', 1);
  const right = car.damagePart('front', -1);
  const activity = new GuidedCarRepair(car);

  assert.equal(activity.act(left, 'test'), false);
  assert.equal(activity.act(left, 'isolate'), true);
  assert.equal(activity.act(left, 'loosen', 0), false);
  assert.equal(activity.act(left, 'disconnect'), true);
  assert.equal(activity.act(left, 'loosen', 0), true);
  assert.equal(activity.act(left, 'loosen', 0), false);
  assert.equal(activity.act(left, 'remove'), false);
  assert.equal(activity.step(right).id, 'isolate');
  assert.equal(activity.act(left, 'loosen', 1), true);
  assert.equal(activity.step(left).id, 'remove');
  assert.equal(left.state, 'damaged');
});

test('a chave catraca não substitui faróis e continua substituindo lanternas traseiras', () => {
  const { tool, driving, car, camera, messages } = repairRig();
  const front = car.damagePart('front', 1);
  const rear = car.damagePart('rear', 1);
  tool.update(0, true);
  tool.equip();

  aimAt(camera, car, front.group);
  swingOnce(tool);
  assert.equal(front.bolts, 0);
  assert.match(messages.at(-1), /Use E/);
  assert.equal(car.loosenBolt(front), null);

  function swingAtRear() {
    const target = rear.group.getWorldPosition(new THREE.Vector3());
    target.x -= 0.09;
    camera.position.set(target.x, target.y + 0.35, target.z - 2.3);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }
  swingAtRear();
  tool.strike();
  tool.update(0.08, true);
  assert.equal(rear.bolts, 1, 'o contato é confirmado no começo da animação');
  assert.equal(tool.engine.controls.pitch, 0, 'a catraca mantém a mira fixa');
  tool.update(0.15, true);
  for (let i = 0; i < 2; i++) {
    swingAtRear();
    swingOnce(tool);
  }
  assert.equal(rear.state, 'removed');
  for (let i = 0; i < 3; i++) {
    swingAtRear();
    swingOnce(tool);
  }
  assert.equal(rear.state, 'new');
  assert.equal(tool.equipped, false);
  assert.equal(driving.repairs, 0, 'o farol ainda impede a conclusão');
});

test('entrar no carro guarda a chave catraca', () => {
  const { tool, driving, car, camera } = repairRig();
  const part = car.damagePart('side');
  tool.update(0, true);
  tool.equip();
  assert.equal(tool.model.visible, true);
  driving.active = true;
  tool.update(1 / 60, true);
  assert.equal(tool.equipped, false);
  assert.equal(tool.model.visible, false);
  aimAt(camera, car, part.group);
  assert.equal(swingOnce(tool), false);
  assert.equal(part.bolts, 0);
});

test('ferramenta próxima da câmera fica oculta e inativa no visor, preservando uso fora do VR', () => {
  const { tool } = repairRig();
  tool.update(0, true);
  tool.equip();
  assert.equal(tool.model.visible, true);
  tool.engine.vr = { active: true, mode: 'cardboard' };
  tool.update(1 / 60, true);
  assert.equal(tool.model.visible, false);
  assert.equal(tool.canUse(), false);
  tool.strike();
  assert.equal(tool.swinging, false);
  assert.equal(tool.equipped, true);
  tool.engine.vr.mode = 'phone';
  tool.update(1 / 60, true);
  assert.equal(tool.model.visible, true);
  assert.equal(tool.canUse(), true);
  tool.engine.vr.active = false;
  tool.update(1 / 60, true);
  assert.equal(tool.model.visible, true);
  tool.dispose();
});
