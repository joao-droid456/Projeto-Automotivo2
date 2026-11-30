import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SlidingGate } from '../src/world/SlidingGate.js';
import { GateMechanism } from '../src/objects/GateMechanism.js';
import { createWorkshop } from '../src/world/Workshop.js';
import { CollisionSystem } from '../src/core/CollisionSystem.js';
import { EquipmentRegistry } from '../src/objects/EquipmentRegistry.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';

const config = JSON.parse(readFileSync(new URL('../public/data/workshop.json', import.meta.url)));
const gateConfig = config.reconstruction.gate;
const materials = Object.fromEntries(
  ['gate', 'frame', 'steel', 'metal', 'dark'].map(key => [key, new THREE.MeshStandardMaterial()]),
);

test('portão começa fechado, bloqueia o vão e libera a passagem depois de abrir', () => {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const gate = new SlidingGate({ gate: gateConfig, materials, collision, parent: scene });
  let opened = 0;
  gate.onOpened = () => { opened++; };
  const player = new THREE.Vector3(gateConfig.x, config.eyeHeight, gateConfig.z - 2);
  assert.equal(collision.blocked(gateConfig.x, gateConfig.z - 0.16), true);
  assert.equal(collision.move(player, 0, 4), true);
  assert.ok(player.z < gateConfig.z, `jogador atravessou o portão fechado em z=${player.z}`);
  assert.equal(gate.open(), true);
  assert.equal(gate.open(), false, 'não reabre enquanto desliza');
  for (let i = 0; i < 200; i++) gate.update(1 / 60);
  assert.equal(gate.isOpen, true);
  assert.equal(opened, 1);
  assert.equal(gate.collider.enabled, false);
  assert.ok(Math.abs(gate.group.position.x - (gateConfig.x + gateConfig.width + 0.12)) < 1e-9);
  assert.equal(collision.move(player, 0, 4), false);
  assert.ok(player.z > gateConfig.z + 2, `jogador ficou preso em z=${player.z}`);
});

test('volante ao lado do portão abre com E e gira durante o movimento', () => {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const gate = new SlidingGate({ gate: gateConfig, materials, collision, parent: scene });
  const mechanism = new GateMechanism(gate, materials, collision);
  scene.add(mechanism.group);
  const registry = new EquipmentRegistry(scene, materials, collision);
  registry.attach(mechanism);
  assert.equal(registry.items.get('mecanismo-do-portao'), mechanism);
  assert.equal(mechanism.available, true);
  assert.ok(Math.hypot(mechanism.anchor.x - gateConfig.x, mechanism.anchor.z - gateConfig.z) < 4.5);
  assert.equal(mechanism.activate(), 'open');
  assert.equal(mechanism.activate(), false);
  assert.equal(mechanism.available, false);
  mechanism.setHighlight(true);
  assert.equal(mechanism.outline.visible, false, 'mecanismo aberto não deve destacar');
  for (let i = 0; i < 30; i++) gate.update(1 / 60);
  mechanism.update();
  assert.ok(mechanism.wheel.rotation.z < -0.1, 'o volante precisa girar');
  for (let i = 0; i < 300; i++) gate.update(1 / 60);
  assert.equal(gate.isOpen, true);
  assert.equal(mechanism.activate(), 'close', 'o mesmo volante precisa fechar o portão');
  for (let i = 0; i < 300; i++) gate.update(1 / 60);
  assert.equal(gate.isClosed, true);
  assert.equal(gate.collider.enabled, true, 'portão fechado volta a bloquear');
  registry.dispose();
});

test('portão fecha sozinho ao sair da faixa do vão e um volante externo o reabre', () => {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const gate = new SlidingGate({ gate: gateConfig, materials, collision, parent: scene });
  const inside = new GateMechanism(gate, materials, collision, 'inside');
  const outside = new GateMechanism(gate, materials, collision, 'outside');
  scene.add(inside.group, outside.group);
  assert.equal(gate.auto('both'), false, 'na faixa do portão o portão permanece como está');
  assert.equal(gate.open(), true);
  for (let i = 0; i < 300; i++) gate.update(1 / 60);
  assert.equal(gate.isOpen, true);
  assert.equal(gate.auto('inside'), true, 'sair da faixa inicia o fechamento');
  assert.equal(gate.auto('outside'), false, 'não reinicia um fechamento em curso');
  for (let i = 0; i < 300; i++) gate.update(1 / 60);
  assert.equal(gate.isClosed, true);
  assert.equal(gate.collider.enabled, true);
  assert.equal(outside.activate(), 'open', 'de fora, o volante externo abre');
  for (let i = 0; i < 300; i++) gate.update(1 / 60);
  assert.equal(gate.isOpen, true);
  assert.equal(collision.blocked(gateConfig.x, gateConfig.z - 0.16), false);
});

test('jogador mira o volante e o E abre o portão pela interação normal', () => {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const gate = new SlidingGate({ gate: gateConfig, materials, collision, parent: scene });
  const mechanism = new GateMechanism(gate, materials, collision);
  scene.add(mechanism.group);
  const registry = new EquipmentRegistry(scene, materials, collision);
  registry.attach(mechanism);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(mechanism.anchor.x, config.eyeHeight, mechanism.anchor.z - 2);
  camera.lookAt(mechanism.anchor);
  camera.updateMatrixWorld();
  const interaction = new InteractionSystem({ camera, config, collision, registry });
  assert.equal(interaction.update(true), mechanism);
  assert.equal(mechanism.outline.visible, true);
  assert.equal(mechanism.activate(), 'open');
  assert.equal(interaction.update(true), null);
  assert.equal(mechanism.outline.visible, false);
  registry.dispose();
});

function build() {
  const original = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, fillText() {},
      }),
    }),
  };
  try {
    const scene = new THREE.Scene(), collision = new CollisionSystem(config.playerRadius);
    return { scene, collision, world: createWorkshop(scene, collision, config) };
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
}

test('oficina mantém o portão fora dos lotes estáticos e permite abri-lo', () => {
  const { scene, collision, world } = build();
  assert.equal(world.gate.group.parent, world.shell);
  assert.ok(world.gate.group.getObjectByName('folha do portão'));
  assert.ok(world.gate.group.getObjectByName('ripas do portão'));
  assert.equal(world.gateMechanisms.length, 2);
  const [inside, outside] = world.gateMechanisms;
  assert.equal(inside.group.parent, world.interior);
  assert.equal(outside.group.parent, world.shell, 'o volante externo sobrevive ao recorte do interior');
  assert.equal(outside.activate(), 'open');
  for (let i = 0; i < 300; i++) world.gate.update(1 / 60);
  assert.equal(world.gate.isOpen, true);
  assert.equal(inside.activate(), 'close');
  for (let i = 0; i < 300; i++) world.gate.update(1 / 60);
  assert.equal(world.gate.isClosed, true);
  assert.equal(collision.blocked(gateConfig.x, gateConfig.z - 0.16), true);
  const registry = new EquipmentRegistry(scene, world.materials, collision);
  for (const mechanism of world.gateMechanisms) registry.attach(mechanism, mechanism.side === 'outside' ? world.shell : world.interior);
  assert.equal(registry.items.size, 2);
  assert.ok(outside.outline.parent === world.shell);
  registry.dispose();
});
