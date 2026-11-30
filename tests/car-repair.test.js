import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CarRepairTool } from '../src/systems/CarRepairTool.js';
import { DrivableCar } from '../src/objects/DrivableCar.js';

function repairRig() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.08, 100);
  camera.position.set(0, 1.3, 3.6);
  camera.lookAt(0, 0.7, 0);
  camera.updateMatrixWorld();
  const car = new DrivableCar();
  scene.add(car.group);
  const messages = [];
  const driving = {
    active: false,
    car,
    needsRepair: true,
    repairs: 0,
    repair() {
      this.repairs += 1;
      this.needsRepair = false;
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

function swingOnce(tool) {
  tool.strike();
  for (let frame = 0; frame < 40 && tool.swinging; frame++) tool.update(1 / 60, true);
  return tool.swinging;
}

test('chave de roda: três batidas na lataria consertam o carro', () => {
  const { tool, driving, car, camera, scene, messages } = repairRig();
  tool.update(0, true);
  tool.toggle();
  assert.equal(tool.equipped, true);
  assert.equal(tool.wrench.visible, true);
  assert.equal(tool.wrench.parent, camera);
  assert.equal(camera.parent, scene);
  for (let i = 0; i < 3; i++) car.addDent(new THREE.Vector3(0.4, 0.62, 0.5), 0.4);
  assert.equal(car.dentPool.filter(lump => lump.visible).length, 3);
  for (let hit = 0; hit < 3; hit++) {
    assert.equal(swingOnce(tool), false, 'o golpe termina sozinho');
  }
  assert.equal(driving.repairs, 1);
  assert.equal(driving.needsRepair, false);
  assert.equal(car.dentPool.some(lump => lump.visible), false);
  assert.equal(tool.equipped, false, 'a chave é guardada ao concluir');
  assert.equal(tool.wrench.visible, false);
  assert.deepEqual(messages, ['Chave de roda na mão. Clique na lataria amassada para martelar três vezes.']);
});

test('golpe longe do carro não inicia nem conta batida', () => {
  const { tool, driving, camera, messages } = repairRig();
  tool.update(0, true);
  tool.toggle();
  camera.position.set(0, 1.3, 12);
  camera.lookAt(0, 0.7, 0);
  camera.updateMatrixWorld();
  tool.strike();
  assert.equal(tool.swinging, false);
  assert.equal(tool.hits, 0);
  assert.equal(driving.repairs, 0);
  assert.match(messages.at(-1), /Aproxime-se do carro/);
});

test('dirigindo ou de mãos vazias a chave de roda não atua', () => {
  const { tool, driving, messages } = repairRig();
  tool.update(0, true);
  driving.active = true;
  tool.toggle();
  assert.equal(tool.equipped, false);
  assert.match(messages.at(-1), /Saia do carro/);
  driving.active = false;
  tool.strike();
  assert.equal(tool.swinging, false);
  tool.toggle();
  assert.equal(tool.equipped, true);
  driving.active = true;
  tool.update(1 / 60, true);
  assert.equal(tool.equipped, false, 'entrar no carro guarda a chave');
  assert.equal(tool.wrench.visible, false);
  assert.equal(tool.hits, 0);
});
