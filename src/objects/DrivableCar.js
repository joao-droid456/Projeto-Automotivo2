import * as THREE from 'three';
import { Vehicle } from './Vehicle.js';
import { createLensFractures } from './VehicleTrim.js';
import { batchStaticWorld } from '../world/StaticBatching.js';
import { createBakedShadow, createShadowTexture } from '../vehicles/BakedShadow.js';
import { disposeObject3D } from '../utils/DisposeUtils.js';

const WHEEL_RADIUS = 0.395;
const STEER_LIMIT = 0.42;
const DENT_POOL = 18;
const BOLTS = 3;
const UP = new THREE.Vector3(0, 1, 0);

// Peça de reposição por zona da batida: frente = farol, traseira = lanterna, lado = retrovisor.
const PART_SPECS = {
  farol: { zone: 'front', label: 'Farol dianteiro' },
  lanterna: { zone: 'rear', label: 'Lanterna traseira' },
  retrovisor: { zone: 'side', label: 'Retrovisor' },
};

/** Carro da pista: o mesmo veículo didático da oficina, com rodas girando e esterçando. */
export class DrivableCar {
  constructor(color = '#347d94') {
    this.group = new THREE.Group();
    this.group.name = 'carro-dirigivel';
    this.body = new THREE.Group();
    this.group.add(this.body);

    this.vehicle = new Vehicle([0, 0, 0], { color, displayOnly: true, serviceWheels: true, clearCabinGlass: true });
    // O veículo didático aponta para -X; a pista usa +Z como frente.
    this.vehicle.group.rotation.y = Math.PI / 2;
    this.body.add(this.vehicle.group);

    this.wheels = this.vehicle.wheels.map(wheel => {
      // Mantém o esterço em Y e a rolagem em Z ao restaurar a orientação da roda pelo quaternion.
      wheel.rotation.reorder('YXZ');
      wheel.traverse(object => { if (object.isMesh) object.userData.static = false; });
      return { wheel, baseYaw: wheel.rotation.y, front: wheel.position.x < 0 };
    });
    for (const stations of Object.values(this.vehicle.trimStations)) {
      for (const part of stations.values()) {
        part.traverse(object => { if (object.isMesh) object.userData.static = false; });
      }
    }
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
    this.dentRay = new THREE.Raycaster(undefined, undefined, 0, 0.85);
    this.dentPool = Array.from({ length: DENT_POOL }, () => {
      const lump = new THREE.Mesh(dentGeometry, dentMaterial);
      lump.visible = false;
      this.dents.add(lump);
      return lump;
    });

    this.components = [];
    this.partsGroup = new THREE.Group();
    this.partsGroup.name = 'peças de reposição';
    this.vehicle.group.add(this.partsGroup);

    this.roll = 0;
    this.time = 0;
    this.damage = 0;
    this.group.add(createBakedShadow(createShadowTexture(), 2.5, 4.7));
  }

  get needsRepair() {
    return this.dentCount() > 0 || this.components.some(component => component.state !== 'new');
  }

  showFlatTire(wheelId, flat) {
    const wheel = this.vehicle.wheelStations.get(wheelId).wheel;
    const tire = wheel.children.find(object => object.userData.inspectionPart === 'tire');
    this.flattenedWheelId = flat ? wheelId : undefined;
    if (flat) wheel.rotation.z = 0;
    tire.scale.y = flat ? 0.72 : 1;
    tire.position.y = flat ? -0.11 : 0;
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
    // Assenta a marca na face atingida, inclusive em painéis recuados em relação ao para-choque.
    const surface = point.clone();
    surface.y = Math.max(surface.y, 0.55);
    const origin = this.dents.localToWorld(surface.clone().addScaledVector(normal, 0.5));
    this.dentRay.set(origin, normal.clone().transformDirection(this.dents.matrixWorld).negate());
    const exterior = this.vehicle.group.children.filter(object => object !== this.dents && object !== this.partsGroup);
    const hit = this.dentRay.intersectObjects(exterior, true).find(({ object }) => object.visible);
    if (hit) surface.copy(this.dents.worldToLocal(hit.point));
    lump.position.copy(surface).addScaledVector(normal, 0.005);
    lump.visible = true;
    lump.userData.normal = normal;
    lump.userData.point = point;
    lump.userData.pressed = false;
    return point;
  }

  repairDent(dent) {
    if (!this.dentPool.includes(dent) || !dent.visible) return null;
    if (dent.userData.pressed) {
      dent.visible = false;
      return 'complete';
    }
    dent.userData.pressed = true;
    dent.scale.multiplyScalar(0.75);
    dent.scale.y *= 0.55;
    return 'reduced';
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
    const original = this.vehicle.trimStations[kind].get(side);
    const [housing, lens, ...details] = original.children;
    const group = new THREE.Group();
    const label = spec.label + (side > 0 ? ' esquerdo' : ' direito');
    group.name = label.toLowerCase();
    group.position.copy(original.position);
    const component = {
      kind, side, label, zone: spec.zone, state: 'damaged', bolts: 0,
      group, original, broken: [], fresh: [],
    };
    const clone = source => {
      const mesh = new THREE.Mesh(source.geometry.clone(), source.material.clone());
      mesh.name = source.name;
      mesh.position.copy(source.position);
      mesh.quaternion.copy(source.quaternion);
      return mesh;
    };
    const attach = (mesh, list) => {
      mesh.userData.repairPart = component;
      mesh.receiveShadow = true;
      group.add(mesh);
      list?.push(mesh);
      return mesh;
    };

    // A lente instalada, a peça na bandeja e o encaixe usam as medidas do conjunto original.
    component.socket = attach(new THREE.Mesh(
      housing.geometry.clone(),
      new THREE.MeshStandardMaterial({ color: '#101619', roughness: 0.92 }),
    ));
    const brokenLens = clone(lens);
    brokenLens.material.color.lerp(new THREE.Color('#657078'), 0.62);
    brokenLens.material.roughness = 0.59;
    brokenLens.material.emissiveIntensity = 0;
    attach(clone(housing), component.broken);
    attach(brokenLens, component.broken);
    attach(createLensFractures(kind, side), component.broken);
    attach(clone(lens), component.fresh);
    attach(clone(housing), component.fresh);
    for (const detail of details) {
      attach(clone(detail), component.fresh);
      if (kind === 'retrovisor') attach(clone(detail), component.broken);
    }
    this.partsGroup.add(group);
    this.applyPartState(component);
    return component;
  }

  applyPartState(component) {
    const broken = component.state === 'damaged';
    component.original.visible = false;
    component.socket.visible = component.state === 'removed';
    for (const mesh of component.broken) mesh.visible = broken;
    for (const mesh of component.fresh) mesh.visible = component.state === 'new';
    component.group.quaternion.copy(component.original.quaternion);
    if (broken) component.group.rotateZ(component.side * 0.06);
  }

  replaceHeadlight(component) {
    if (component.kind !== 'farol' || !this.components.includes(component)) return;
    component.state = 'new';
    component.bolts = 0;
    this.applyPartState(component);
  }

  loosenBolt(component) {
    if (!component || component.kind === 'farol' || component.state !== 'damaged') return null;
    component.bolts = Math.min(BOLTS, component.bolts + 1);
    if (component.bolts < BOLTS) return { state: 'damaged', bolts: component.bolts };
    component.state = 'removed';
    component.bolts = 0;
    this.applyPartState(component);
    return { state: 'removed', bolts: BOLTS };
  }

  installBolt(component) {
    if (!component || component.kind === 'farol' || component.state !== 'removed') return null;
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
    const dents = this.dentPool.filter(dent => dent.visible);
    if (!dents.length) return out.set(-2, 0.62, 0);
    out.set(0, 0, 0);
    for (const dent of dents) out.add(dent.userData.point);
    return out.multiplyScalar(1 / dents.length);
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
    for (const lump of this.dentPool) lump.visible = false;
    for (const component of this.components) {
      component.original.visible = true;
      this.partsGroup.remove(component.group);
      disposeObject3D(component.group);
    }
    this.components = [];
  }

  update(dt, { speed = 0, steer = 0, turnAcceleration = 0 } = {}) {
    const h = Math.min(Math.max(dt, 0), 0.05);
    this.time += h;
    const rollDelta = (speed * h) / WHEEL_RADIUS;
    for (const { wheel, baseYaw, front } of this.wheels) {
      wheel.rotation.y = baseYaw - (front ? steer * STEER_LIMIT : 0);
      if (wheel.userData.inspectionPart !== this.flattenedWheelId) {
        wheel.rotation.z += rollDelta * Math.sign(wheel.position.z);
      }
    }
    const targetRoll = -THREE.MathUtils.clamp(turnAcceleration / 8, -1, 1) * 0.055;
    this.roll = h > 0 ? THREE.MathUtils.damp(this.roll, targetRoll, 7, h) : targetRoll;
    this.body.rotation.z = this.roll;
    const rattle = this.damage * Math.min(1, Math.abs(speed) / 20) * 0.011;
    this.body.rotation.x = rattle * Math.sin(this.time * (13 + Math.abs(speed) * 0.6));
  }
}
