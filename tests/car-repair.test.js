import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CarRepairTool } from '../src/systems/CarRepairTool.js';
import { DrivableCar } from '../src/objects/DrivableCar.js';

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

function frontDent(car, x = 0.4) {
  // Coordenadas de mundo: a frente do carro aponta para +Z e os dentes ficam no para-choque.
  car.addDent(new THREE.Vector3(x, 0.7, 1.95), 0.4);
  car.group.updateMatrixWorld(true);
  const lump = car.dentPool.filter(item => item.visible).at(-1);
  return lump.getWorldPosition(new THREE.Vector3());
}

test('martelo de plancha: três batidas por amassado e o carro é liberado ao fim', () => {
  const { tool, driving, car, camera, messages } = repairRig();
  tool.update(0, true);
  tool.select('martelo');
  assert.equal(tool.equipped, true);
  assert.equal(tool.models.martelo.visible, true);
  assert.equal(tool.models.chave.visible, false);
  const first = frontDent(car, 0.4);
  const second = frontDent(car, -0.4);
  assert.equal(car.dentCount(), 2);
  for (let hit = 0; hit < 3; hit++) {
    aimAt(camera, car, first);
    assert.equal(swingOnce(tool), false, 'o golpe termina sozinho');
  }
  assert.equal(car.dentCount(), 1);
  assert.match(messages.at(-1), /Restam 1/);
  for (let hit = 0; hit < 3; hit++) {
    aimAt(camera, car, second);
    swingOnce(tool);
  }
  assert.equal(car.dentCount(), 0);
  assert.equal(driving.repairs, 1);
  assert.equal(tool.equipped, false, 'a ferramenta é guardada ao concluir');
  assert.match(messages.at(-1), /Serviço concluído/);
});

test('martelo fora de alcance não conta batida', () => {
  const { tool, car, camera, messages } = repairRig();
  tool.update(0, true);
  tool.select('martelo');
  frontDent(car, 0);
  camera.position.set(0, 1.3, 12);
  camera.lookAt(0, 0.7, 0);
  camera.updateMatrixWorld();
  tool.strike();
  assert.equal(tool.swinging, false);
  assert.equal(car.dentCount(), 1);
  assert.match(messages.at(-1), /Aproxime-se do carro/);
});

test('chave catraca: soltar 3 parafusos, remover e instalar a peça nova', () => {
  const { tool, driving, car, camera, messages } = repairRig();
  tool.update(0, true);
  const component = car.damagePart('front', 1);
  assert.equal(component.state, 'damaged');
  tool.select('chave');
  const target = component.group.getWorldPosition(new THREE.Vector3());
  for (let bolt = 1; bolt <= 3; bolt++) {
    aimAt(camera, car, target);
    swingOnce(tool);
    if (bolt < 3) {
      assert.equal(component.state, 'damaged');
      assert.match(messages.at(-1), new RegExp(`parafuso ${bolt}/3`));
    }
  }
  assert.equal(component.state, 'removed');
  assert.match(messages.at(-1), /os 3 parafusos saíram/);
  assert.equal(component.bolts, 0);
  for (let bolt = 1; bolt <= 3; bolt++) {
    aimAt(camera, car, target);
    swingOnce(tool);
    if (bolt < 3) assert.equal(component.state, 'removed');
  }
  assert.equal(component.state, 'new');
  assert.equal(component.fresh.every(mesh => mesh.visible), true);
  assert.equal(component.broken.every(mesh => !mesh.visible), true);
  assert.equal(driving.repairs, 1);
  assert.equal(tool.equipped, false);
});

test('o reparo só fecha com a lataria planchada e a peça trocada', () => {
  const { tool, driving, car, camera } = repairRig();
  tool.update(0, true);
  const dent = frontDent(car, 0.2);
  const component = car.damagePart('front', 1);
  tool.select('martelo');
  for (let hit = 0; hit < 3; hit++) {
    aimAt(camera, car, dent);
    swingOnce(tool);
  }
  assert.equal(car.dentCount(), 0);
  assert.equal(driving.repairs, 0, 'a peça danificada ainda impede a liberação');
  assert.equal(tool.equipped, true);
  tool.select('chave');
  const target = component.group.getWorldPosition(new THREE.Vector3());
  for (let click = 0; click < 6; click++) {
    aimAt(camera, car, target);
    swingOnce(tool);
  }
  assert.equal(component.state, 'new');
  assert.equal(driving.repairs, 1);
});

test('dirigindo ou de mãos vazias as ferramentas não atuam', () => {
  const { tool, driving, car, camera, messages } = repairRig();
  tool.update(0, true);
  driving.active = true;
  tool.select('martelo');
  assert.equal(tool.equipped, false);
  assert.match(messages.at(-1), /Saia do carro/);
  driving.active = false;
  car.addDent(new THREE.Vector3(-1.8, 0.7, 0), 0.4);
  tool.update(1 / 60, true);
  tool.select('martelo');
  assert.equal(tool.equipped, true);
  driving.active = true;
  tool.update(1 / 60, true);
  assert.equal(tool.equipped, false, 'entrar no carro guarda a ferramenta');
  assert.equal(tool.models.martelo.visible, false);
  camera.position.set(0, 1.3, 4);
  camera.updateMatrixWorld();
  assert.equal(swingOnce(tool), false);
  assert.equal(car.dentCount(), 1);
});
