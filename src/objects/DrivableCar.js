import * as THREE from 'three';
import { Vehicle } from './Vehicle.js';
import { batchStaticWorld } from '../world/StaticBatching.js';
import { createBakedShadow, createShadowTexture } from '../vehicles/BakedShadow.js';
import { disposeObject3D } from '../utils/DisposeUtils.js';

const WHEEL_RADIUS = 0.395;
const STEER_LIMIT = 0.42;
const DENT_POOL = 18;
const DENT_HITS = 3;
const BOLTS = 3;
const DENT_REACH = 0.75;
const UP = new THREE.Vector3(0, 1, 0);

// Peça de reposição por zona da batida: frente = farol, traseira = lanterna, lado = retrovisor.
const PART_SPECS = {
  farol: { zone: 'front', label: 'Farol dianteiro', x: -2.02, y: 0.88, z: 0.56, lens: '#dfe6e2', glow: '#ffe3a6' },
  lanterna: { zone: 'rear', label: 'Lanterna traseira', x: 2.02, y: 0.88, z: 0.58, lens: '#ffd9d2', glow: '#ff3b2f' },
  retrovisor: { zone: 'side', label: 'Retrovisor', x: -0.68, y: 1.23, z: 0.92, lens: '#b9ced6', glow: null },
};

/** Carro da pista: o mesmo veículo didático da oficina, com rodas girando e esterçando. */
export class DrivableCar {
  constructor(color = '#347d94') {
    this.group = new THREE.Group();
    this.group.name = 'carro-dirigivel';
    this.color = color;
    this.body = new THREE.Group();
    this.group.add(this.body);

    this.vehicle = new Vehicle([0, 0, 0], { color, displayOnly: true });
    // O veículo didático aponta para -X; a pista usa +Z como frente.
    this.vehicle.group.rotation.y = Math.PI / 2;
    this.body.add(this.vehicle.group);

    this.wheels = this.vehicle.wheels.map(wheel => {
      wheel.traverse(object => { if (object.isMesh) object.userData.static = false; });
      return { wheel, baseYaw: wheel.rotation.y, front: wheel.position.x < 0 };
    });
    batchStaticWorld(this.vehicle.group);

    this.damageLevel = 0;
    this.dentIndex = 0;
    const dentGeometry = new THREE.SphereGeometry(0.12, 9, 7);
    const vertex = new THREE.Vector3();
    const position = dentGeometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i);
      vertex.multiplyScalar(1 + 0.1 * Math.sin(vertex.x * 41 + vertex.y * 27 + vertex.z * 53));
      position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
    dentGeometry.computeVertexNormals();
    const dentMaterial = new THREE.MeshStandardMaterial({
      color: '#767f81',
      roughness: 0.55,
      metalness: 0.5,
    });
    this.dents = new THREE.Group();
    this.dents.name = 'amassados do carro';
    this.vehicle.group.add(this.dents);
    this.dentPool = Array.from({ length: DENT_POOL }, () => {
      const lump = new THREE.Mesh(dentGeometry, dentMaterial);
      lump.visible = false;
      this.dents.add(lump);
      return lump;
    });
    this.hitPoints = [];

    this.components = [];
    this.partsGroup = new THREE.Group();
    this.partsGroup.name = 'peças de reposição';
    this.vehicle.group.add(this.partsGroup);

    this.spin = 0;
    this.roll = 0;
    this.time = 0;
    this.damage = 0;
    this.group.add(createBakedShadow(createShadowTexture(), 2.5, 4.7));
  }

  get needsRepair() {
    return this.dentCount() > 0 || this.components.some(component => component.state !== 'new');
  }

  dentCount() {
    return this.dentPool.reduce((count, lump) => count + Number(lump.visible), 0);
  }

  addDent(worldPoint, severity = 0.6) {
    this.group.updateMatrixWorld(true);
    const point = this.dents.worldToLocal(worldPoint.clone());
    point.x = THREE.MathUtils.clamp(point.x, -2.02, 2.02);
    point.y = THREE.MathUtils.clamp(point.y, 0.34, 1.1);
    point.z = THREE.MathUtils.clamp(point.z, -0.86, 0.86);
    const lump = this.dentPool[this.dentIndex++ % DENT_POOL];
    const size = 0.65 + severity * 0.9;
    const normal =
      Math.abs(point.x) / 2.02 >= Math.abs(point.z) / 0.86
        ? new THREE.Vector3(Math.sign(point.x) || 1, 0, 0)
        : new THREE.Vector3(0, 0, Math.sign(point.z) || 1);
    const twist = new THREE.Quaternion().setFromAxisAngle(normal, Math.random() * Math.PI * 2);
    lump.quaternion.setFromUnitVectors(UP, normal).premultiply(twist);
    lump.scale.set(size * (0.8 + Math.random() * 0.35), size * 0.4, size * (0.7 + Math.random() * 0.3));
    lump.position.copy(point).addScaledVector(normal, -0.04);
    lump.visible = true;
    lump.userData.hits = 0;
    lump.userData.normal = normal;
    lump.userData.point = point.clone();
    lump.userData.size = size;
    this.hitPoints.push(point.clone());
    return point;
  }

  hasDentAt(worldPoint, reach = DENT_REACH) {
    const local = this.dents.worldToLocal(worldPoint.clone());
    return this.dentPool.some(lump => lump.visible && lump.position.distanceTo(local) <= reach);
  }

  /** Martelada manual: cada amassado pede três golpes antes de sumir da chapa. */
  hammerAt(worldPoint) {
    const local = this.dents.worldToLocal(worldPoint.clone());
    let target = null;
    let best = DENT_REACH;
    for (const lump of this.dentPool) {
      if (!lump.visible) continue;
      const distance = lump.position.distanceTo(local);
      if (distance <= best) {
        target = lump;
        best = distance;
      }
    }
    if (!target) return null;
    target.userData.hits += 1;
    if (target.userData.hits >= DENT_HITS) {
      target.visible = false;
      const index = this.hitPoints.indexOf(target.userData.point);
      if (index >= 0) this.hitPoints.splice(index, 1);
      return { hits: DENT_HITS, removed: true, remaining: this.dentCount() };
    }
    target.scale.multiplyScalar(0.8);
    target.position.addScaledVector(target.userData.normal, 0.012);
    return { hits: target.userData.hits, removed: false, remaining: this.dentCount() };
  }

  /** Batida da frente/traseira/lado cria (ou reaviva) a peça danificada daquele canto. */
  damagePart(zone, side = 1) {
    const kind = zone === 'front' ? 'farol' : zone === 'rear' ? 'lanterna' : 'retrovisor';
    const sign = side >= 0 ? 1 : -1;
    let component = this.components.find(item => item.kind === kind && item.side === sign);
    if (!component) {
      component = this.createRepairPart(kind, sign);
      this.components.push(component);
    }
    component.state = 'damaged';
    component.bolts = 0;
    this.applyPartState(component);
    return component;
  }

  createRepairPart(kind, side) {
    const spec = PART_SPECS[kind];
    const group = new THREE.Group();
    const label = `${spec.label} ${side > 0 ? 'esquerdo' : 'direito'}`;
    group.name = label.toLowerCase();
    group.position.set(spec.x, spec.y, side * spec.z);
    const component = {
      kind,
      side,
      label,
      zone: spec.zone,
      state: 'damaged',
      bolts: 0,
      group,
      broken: [],
      fresh: [],
    };
    const shell = new THREE.MeshStandardMaterial({ color: this.color, roughness: 0.45, metalness: 0.45 });
    const brokenGlass = new THREE.MeshStandardMaterial({ color: '#a9b0b0', roughness: 0.38, metalness: 0.3 });
    const crackMaterial = new THREE.MeshStandardMaterial({ color: '#242a2a', roughness: 0.9 });
    const freshGlass = new THREE.MeshStandardMaterial({
      color: spec.lens,
      emissive: spec.glow ? new THREE.Color(spec.glow) : new THREE.Color('#000000'),
      emissiveIntensity: spec.glow ? 0.55 : 0,
      roughness: spec.glow ? 0.24 : 0.08,
      metalness: spec.glow ? 0.2 : 0.9,
    });
    const socketMaterial = new THREE.MeshStandardMaterial({ color: '#0c0f10', roughness: 0.92 });
    const add = (list, mesh) => {
      mesh.userData.repairPart = component;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      group.add(mesh);
      list.push(mesh);
      return mesh;
    };
    const addSocket = mesh => {
      mesh.userData.repairPart = component;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    if (kind === 'retrovisor') {
      add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.04), shell));
      addSocket(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.075, 0.05), socketMaterial));
      const glassBroken = add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.062, 0.008), brokenGlass));
      glassBroken.position.z = side * 0.024;
      glassBroken.rotation.z = 0.12;
      const crack = add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.006, 0.004), shell));
      crack.position.set(0.01, 0.01, side * 0.03);
      crack.rotation.z = 0.5;
      const glassFresh = add(component.fresh, new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.01), freshGlass));
      glassFresh.position.z = side * 0.024;
    } else {
      add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.31), shell));
      const socket = addSocket(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.125, 0.25), socketMaterial));
      const out = kind === 'farol' ? -1 : 1;
      socket.position.x = out * 0.015;
      const lensBroken = add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.1, 0.23), brokenGlass));
      lensBroken.position.x = out * 0.045;
      lensBroken.rotation.z = 0.06;
      const shard = add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.045, 0.07), brokenGlass));
      shard.position.set(out * 0.05, 0.03, -0.055);
      shard.rotation.x = 0.4;
      for (const [tilt, shift] of [[0.55, -0.03], [-0.4, 0.04]]) {
        const crack = add(component.broken, new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.2), crackMaterial));
        crack.position.set(out * 0.054, shift, 0);
        crack.rotation.x = tilt;
      }
      const lensFresh = add(component.fresh, new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.11, 0.245), freshGlass));
      lensFresh.position.x = out * 0.045;
    }
    this.partsGroup.add(group);
    this.applyPartState(component);
    return component;
  }

  applyPartState(component) {
    const broken = component.state === 'damaged';
    for (const mesh of component.broken) mesh.visible = broken;
    for (const mesh of component.fresh) mesh.visible = component.state === 'new';
    component.group.rotation.z = broken ? component.side * 0.06 : 0;
  }

  loosenBolt(component) {
    if (!component || component.state !== 'damaged') return null;
    component.bolts = Math.min(BOLTS, component.bolts + 1);
    if (component.bolts < BOLTS) return { state: 'damaged', bolts: component.bolts };
    component.state = 'removed';
    component.bolts = 0;
    this.applyPartState(component);
    return { state: 'removed', bolts: BOLTS };
  }

  installBolt(component) {
    if (!component || component.state !== 'removed') return null;
    component.bolts = Math.min(BOLTS, component.bolts + 1);
    if (component.bolts < BOLTS) return { state: 'removed', bolts: component.bolts };
    component.state = 'new';
    component.bolts = 0;
    this.applyPartState(component);
    return { state: 'new', bolts: BOLTS };
  }

  setDamage(level) {
    this.damage = Math.max(0, Math.min(1, level));
  }

  damageCentroid(out = new THREE.Vector3()) {
    if (!this.hitPoints.length) return out.set(-2, 0.62, 0);
    out.set(0, 0, 0);
    for (const point of this.hitPoints) out.add(point);
    return out.multiplyScalar(1 / this.hitPoints.length);
  }

  repairZone() {
    const centroid = this.damageCentroid(new THREE.Vector3());
    return Math.abs(centroid.x) / 2.02 >= Math.abs(centroid.z) / 0.86
      ? centroid.x < 0 ? 'front' : 'rear'
      : 'side';
  }

  repairFocus(point = new THREE.Vector3(), normal = new THREE.Vector3()) {
    this.group.updateMatrixWorld(true);
    const zone = this.repairZone();
    const centroid = this.damageCentroid(new THREE.Vector3());
    if (zone === 'side') normal.set(0, 0, Math.sign(centroid.z) || 1);
    else normal.set(Math.sign(centroid.x) || -1, 0, 0);
    point.copy(centroid);
    this.dents.localToWorld(point);
    normal.transformDirection(this.dents.matrixWorld);
    return zone;
  }

  settleRepair() {
    this.damage = 0;
    this.hitPoints = [];
    for (const lump of this.dentPool) lump.visible = false;
    for (const component of this.components) {
      component.state = 'new';
      component.bolts = 0;
      this.applyPartState(component);
    }
  }

  resetDamage() {
    this.damage = 0;
    this.dentIndex = 0;
    this.hitPoints = [];
    for (const lump of this.dentPool) lump.visible = false;
    for (const component of this.components) {
      this.partsGroup.remove(component.group);
      disposeObject3D(component.group);
    }
    this.components = [];
  }

  update(dt, { speed = 0, steer = 0 } = {}) {
    const h = Math.min(Math.max(dt, 0), 0.05);
    this.time += h;
    this.spin += (speed * h) / WHEEL_RADIUS;
    for (const { wheel, baseYaw, front } of this.wheels) {
      wheel.rotation.y = baseYaw + (front ? steer * STEER_LIMIT : 0);
      wheel.rotation.z = this.spin;
    }
    const targetRoll = -steer * Math.min(1, Math.abs(speed) / 18) * 0.055;
    this.roll += (targetRoll - this.roll) * (1 - Math.exp(-7 * h));
    this.body.rotation.z = this.roll;
    const rattle = this.damage * Math.min(1, Math.abs(speed) / 20) * 0.011;
    this.body.rotation.x = rattle * Math.sin(this.time * (13 + Math.abs(speed) * 0.6));
  }
}
