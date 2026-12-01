import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { DrivingSystem } from '../src/systems/DrivingSystem.js';
import { TireStack } from '../src/objects/TireStack.js';
import { CollisionSystem } from '../src/core/CollisionSystem.js';

const config = JSON.parse(readFileSync(new URL('../public/data/workshop.json', import.meta.url)));

function tireRig(tireX) {
  const scene = new THREE.Scene();
  const collision = new CollisionSystem(config.playerRadius);
  const camera = new THREE.PerspectiveCamera();
  const controls = {
    keys: new Set(), stick: { x: 0, y: 0 }, active: true, yaw: 0, pitch: 0,
    clear() { this.keys.clear(); this.stick.x = this.stick.y = 0; },
    applyRotation() {},
  };
  const [sx, sz] = config.driving.spawn;
  const collider = collision.addBox(tireX, sz, 1.1, 1.1, 'pilha de pneus');
  const stack = new TireStack({
    x: tireX,
    z: sz,
    collider,
    geometry: new THREE.TorusGeometry(0.36, 0.13, 6, 12).rotateX(Math.PI / 2),
    material: new THREE.MeshStandardMaterial(),
    root: scene,
  });
  const engine = {
    scene, camera, collision, controls, config,
    outdoor: { layout: { spawn: config.driving.spawn, heading: config.driving.heading }, stacks: [stack] },
  };
  const driving = new DrivingSystem(engine);
  camera.position.set(sx, config.eyeHeight, sz);
  return { driving, controls, collision, camera, stack, collider, sx, sz };
}

test('bater na pilha de pneus espalha os pneus sem amassar o carro', () => {
  const { driving, controls, stack, collider, sx } = tireRig(config.driving.spawn[0] + 18);
  let crashes = 0;
  driving.onCrash = () => { crashes++; };
  assert.equal(driving.enter(), true);
  controls.keys.add('KeyW');
  let knockedAt = -1;
  for (let i = 0; i < 60 * 6 && !stack.knocked; i++) {
    driving.update(1 / 60);
    if (stack.knocked) knockedAt = i;
  }
  assert.ok(stack.knocked, 'o carro não alcançou a pilha de pneus');
  assert.ok(knockedAt >= 0);
  assert.equal(collider.enabled, false);
  assert.equal(crashes, 0, 'pneus não podem contar como batida');
  assert.equal(driving.damage, 0);
  assert.equal(driving.needsRepair, false);
  assert.equal(driving.car.dentPool.some(lump => lump.visible), false);
  assert.ok(stack.bodies.some(body => body.velocity.length() > 1));
  assert.equal(stack.bodies.every(body => !body.resting), true);
  for (let i = 0; i < 60 * 3; i++) driving.update(1 / 60);
  controls.keys.clear();
  assert.ok(driving.motion.x > sx + 20, `carro parou em ${driving.motion.x.toFixed(1)}`);
  assert.equal(driving.damage, 0);
});

test('pneus espalhados caem, quicam e assentam no chão', () => {
  const { stack, collision, sz } = tireRig(0);
  assert.equal(collision.blocked(0, sz), true);
  stack.knock(1, 0, 12);
  assert.equal(collision.blocked(0, sz), false, 'a pilha deixa de bloquear');
  const start = stack.bodies.map(body => body.position.clone());
  for (let i = 0; i < 60 * 8; i++) stack.update(1 / 60);
  for (const [index, body] of stack.bodies.entries()) {
    assert.equal(body.resting, true);
    assert.ok(Math.abs(body.position.y - 0.13) < 0.001);
    assert.ok(body.position.distanceTo(start[index]) > 1, 'o pneu precisa voar para longe');
  }
});
