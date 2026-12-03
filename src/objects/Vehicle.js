import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createUndercarriage } from './Undercarriage.js';
import { createHoodSkin, createVehicleExterior } from './VehicleExterior.js';
import { createVehicleInterior } from './VehicleInterior.js';
import { createServiceTrim } from './VehicleTrim.js';

const metal = new THREE.MeshStandardMaterial({ color: '#a9afb0', roughness: 0.32, metalness: 0.8 });
const rubber = new THREE.MeshStandardMaterial({ color: '#252628', roughness: 0.93 });
const black = new THREE.MeshStandardMaterial({ color: '#202a2c', roughness: 0.6 });
const paint = color => new THREE.MeshPhysicalMaterial({ color, roughness: 0.44, metalness: 0.18, clearcoat: 0.25, clearcoatRoughness: 0.35 });
function bodyPaint(color, detailed) {
  if (!detailed) return new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.24 });
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 2143;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 237 + (seed >>> 28);
    pixels.set([value, value, value, 255], i);
  }
  const finish = new THREE.DataTexture(pixels, size, size);
  finish.wrapS = finish.wrapT = THREE.RepeatWrapping;
  finish.repeat.set(15, 9);
  finish.generateMipmaps = true;
  finish.minFilter = THREE.LinearMipmapLinearFilter;
  finish.magFilter = THREE.LinearFilter;
  finish.needsUpdate = true;
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 0.34, metalness: 0.28, clearcoat: 0.66, clearcoatRoughness: 0.24,
    roughnessMap: finish,
  });
}

function radialProfile(points, segments) {
  return new THREE.LatheGeometry(points.map(([radius, depth]) => new THREE.Vector2(radius, depth)), segments)
    .rotateX(Math.PI / 2);
}
const mesh = (geometry, material, position, parent) => {
  const m = new THREE.Mesh(geometry, material); m.position.set(...position); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
};
export function cylinder(radius, depth, material, position, parent, segments = 40) {
  const m = mesh(new THREE.CylinderGeometry(radius, radius, depth, segments), material, position, parent); m.rotation.x = Math.PI / 2; return m;
}

export function createWheel(simple = false) {
  const group = new THREE.Group();
  const tag = (object, id) => { object.userData.inspectionPart = id; return object; };
  const segments = simple ? 20 : 36;
  const tire = radialProfile([
    [0.226, -0.086], [0.35, -0.125],
    [0.395, -0.074], [0.395, 0.074], [0.35, 0.125],
    [0.226, 0.086], [0.226, -0.086],
  ], segments);
  tag(mesh(tire, rubber, [0, 0, 0], group), 'tire');
  tag(cylinder(0.231, 0.154, black, [0, 0, 0.01], group, segments), 'wheel-rim');
  const lip = radialProfile([[0.212, 0.113], [0.224, 0.115], [0.235, 0.102], [0.233, 0.092]], segments);
  tag(mesh(lip, metal, [0, 0, 0], group), 'wheel-rim');
  const cap = new THREE.Shape();
  cap.absarc(0, 0, 0.217, 0, Math.PI * 2);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const vent = new THREE.Path();
    vent.absellipse(0.165 * Math.cos(angle), 0.165 * Math.sin(angle), 0.032, 0.017, 0, Math.PI * 2, true, angle + Math.PI / 2);
    cap.holes.push(vent);
  }
  tag(mesh(new THREE.ShapeGeometry(cap, 3), metal, [0, 0, 0.113], group), 'wheel-opening');
  tag(cylinder(0.063, 0.031, metal, [0, 0, 0.129], group, 16), 'wheel-center-cap');
  if (simple) return group;
  // Blocos repetidos da banda são instanciados, sem uma chamada de desenho por bloco.
  const tread = new THREE.InstancedMesh(new THREE.BoxGeometry(0.045, 0.009, 0.18), rubber, 52);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 52; i++) { const a = i / 52 * Math.PI * 2; dummy.position.set(Math.sin(a) * 0.392, Math.cos(a) * 0.392, 0); dummy.rotation.z = -a; dummy.updateMatrix(); tread.setMatrixAt(i, dummy.matrix); }
  tread.castShadow = true; group.add(tread);
  tag(tread, 'tire-tread');
  return group;
}

function wheelBoltPositions() {
  return Array.from({ length: 4 }, (_, i) => {
    const angle = i * Math.PI / 2;
    return new THREE.Vector3(Math.sin(angle) * 0.105, Math.cos(angle) * 0.105, 0.17);
  });
}

function createWheelBolts(wheel, positions = wheelBoltPositions()) {
  return positions.map(position => {
    const bolt = cylinder(0.023, 0.045, metal.clone(), position.toArray(), wheel, 6);
    bolt.userData.inspectionPart = 'wheel-fastener';
    return bolt;
  });
}

export class Vehicle {
  constructor(position = [5.2, 0, -3], options = {}) {
    const displayOnly = options.displayOnly === true;
    const round = (size, material, pos, parent, radius = 0.05) => mesh(
      new RoundedBoxGeometry(...size, 1, radius), material, pos, parent);
    this.group = new THREE.Group(); this.group.position.set(...position);
    this.group.name = 'veiculo-didatico-estimado';
    this.group.userData.dynamic = !options.color;
    const body = bodyPaint(options.color || '#347d94', !displayOnly || options.serviceWheels);
    const glass = displayOnly
      ? new THREE.MeshStandardMaterial({ color: '#273c47', metalness: 0.37, roughness: 0.2, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ color: '#344d57', metalness: 0.22, transparent: true, opacity: 0.69, depthWrite: false, side: THREE.DoubleSide });
    glass.userData.inspectionPart = 'glass';
    if (options.clearCabinGlass) {
      glass.color.set('#b6d4db');
      glass.transparent = true;
      glass.opacity = 0.12;
      glass.depthWrite = false;
    }
    round([3.85, 0.36, 1.56], black, [0, 0.51, 0], this.group);
    this.undercarriage = createUndercarriage({ metal, black, rubber, serviceable: options.serviceable });
    this.group.add(this.undercarriage);
    const rear = new THREE.MeshStandardMaterial({
      color: '#96162c', emissive: '#51121b', emissiveIntensity: 0.24, roughness: 0.26, metalness: 0.22,
    });
    this.group.add(createVehicleExterior({ body, trim: black, metal, glass, brake: rear, fixedWipers: displayOnly }));
    this.interior = createVehicleInterior();
    this.group.add(this.interior);
    this.headlightMaterial = new THREE.MeshStandardMaterial({ color: '#7d939e', emissive: '#c8e9ff', emissiveIntensity: 0.05, roughness: 0.22, metalness: 0.36 });
    this.indicatorMaterial = new THREE.MeshStandardMaterial({ color: '#be803c', emissive: '#ff9800', emissiveIntensity: 0, roughness: 0.28 });
    this.trimStations = createServiceTrim(this.group, {
      trim: black, rear, headlight: this.headlightMaterial, indicator: this.indicatorMaterial,
    });
    this.headlights = this.trimStations.farol;
    this.hood = new THREE.Group(); this.hood.position.set(-0.94, 1.08, 0); this.group.add(this.hood);
    this.hood.userData.inspectionPart = 'hood';
    const hoodPaint = body.clone();
    hoodPaint.side = THREE.DoubleSide;
    this.hood.add(createHoodSkin(hoodPaint));
    if (displayOnly) {
      this.wheels = [];
      if (options.serviceWheels) this.wheelStations = new Map();
      for (const x of [-1.24, 1.21]) for (const side of [-1, 1]) {
        const wheel = createWheel(true);
        wheel.userData.inspectionPart = `${x < 0 ? 'front' : 'rear'}-wheel-${side > 0 ? 'left' : 'right'}`;
        wheel.position.set(x, 0.4, side * 0.84);
        if (side < 0) wheel.rotation.y = Math.PI;
        this.group.add(wheel);
        this.wheels.push(wheel);
        if (this.wheelStations) {
          this.wheelStations.set(wheel.userData.inspectionPart, { wheel, bolts: createWheelBolts(wheel) });
        }
      }
      this.group.traverse(o => {
        if (!o.isMesh) return;
        o.userData.static = true;
        // Windows do not cast solid shadows onto the body below them.
        if (o.material === glass) o.castShadow = false;
      });
      if (options.serviceable) this.hood.traverse(o => { o.userData.static = false; });
      this.interior.traverse(o => { o.userData.static = false; });
      return;
    }
    // Alturas contidas sob a face inferior do capô fechado (y ≈ 1,01).
    this.engine = new THREE.Group(); this.engine.position.set(-1.4, 0.74, 0); this.group.add(this.engine);
    round([0.6, 0.28, 0.65], metal, [0, 0, 0], this.engine);
    round([0.63, 0.06, 0.38], black, [0, 0.16, 0], this.engine);
    for (let i = 0; i < 4; i++) cylinder(0.03, 0.1, metal, [-0.23 + i * 0.15, 0.19, 0], this.engine);
    this.airbox = new THREE.Group(); this.airbox.position.set(-1.42, 0.88, 0.43); this.group.add(this.airbox);
    round([0.48, 0.08, 0.35], black, [0, 0, 0], this.airbox, 0.035);
    this.filter = round([0.39, 0.04, 0.27], paint('#c9b48a'), [0, 0.045, 0], this.airbox, 0.015);
    for (let i = 0; i < 10; i++) round([0.018, 0.014, 0.24], metal, [-0.17 + i * 0.038, 0.024, 0], this.filter, 0.005);
    this.filterCover = round([0.48, 0.05, 0.35], black, [0, 0.075, 0], this.airbox, 0.025);
    this.battery = new THREE.Group(); this.battery.position.set(-1.45, 0.86, -0.46); this.group.add(this.battery);
    this.engine.userData.inspectionPart = 'engine';
    this.airbox.userData.inspectionPart = 'filter';
    this.battery.userData.inspectionPart = 'battery';
    round([0.42, 0.18, 0.28], black, [0, 0, 0], this.battery, 0.025);
    this.terminals = [];
    for (const side of [-1, 1]) {
      const terminal = round([0.075, 0.05, 0.075], paint(side > 0 ? '#df493e' : '#849397'), [side * 0.13, 0.11, 0], this.battery, 0.015);
      this.terminals.push(terminal);
    }
    this.lightsOn = false; this.hazardsOn = false; this.lightTime = 0;
    this.filterCoverLift = 0; this.filterLift = 0;
    // Peças de manutenção adicionais: limpador, lavador, bobina/vela e válvulas.
    this.wiper = new THREE.Group(); this.wiper.position.set(-0.935, 1.24, 0); this.group.add(this.wiper);
    this.wiper.userData.inspectionPart = 'wiper-arm';
    this.wiperBladeMaterial = new THREE.MeshStandardMaterial({ color: '#565b5e', roughness: 0.9 });
    this.wiperBlades = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.z = side * 0.3; arm.rotation.y = 0.16; this.wiper.add(arm);
      mesh(new THREE.BoxGeometry(0.022, 0.02, 0.46), black, [0, 0, 0], arm).userData.inspectionPart = 'wiper-arm';
      this.wiperBlades.push(
        mesh(new THREE.BoxGeometry(0.026, 0.028, 0.44), this.wiperBladeMaterial, [0.012, -0.02, 0.01], arm),
      );
      this.wiperBlades.at(-1).userData.inspectionPart = 'wiper-blade';
    }
    this.washer = new THREE.Group(); this.washer.position.set(-1.7, 0.8, 0.66); this.group.add(this.washer);
    this.washer.userData.inspectionPart = 'washer';
    round([0.2, 0.3, 0.16], new THREE.MeshStandardMaterial({ color: '#d5dad9', roughness: 0.5, metalness: 0.08 }), [0, 0, 0], this.washer, 0.03);
    this.washerFluid = round([0.14, 0.22, 0.025], new THREE.MeshStandardMaterial({ color: '#4aa7d8', roughness: 0.35, metalness: 0.05 }), [0, -0.02, 0.086], this.washer, 0.01);
    this.washerFluid.userData.inspectionPart = 'washer';
    this.washerCap = round([0.07, 0.03, 0.07], black, [0, 0.17, 0], this.washer, 0.008);
    this.washerCap.userData.inspectionPart = 'washer-cap';
    this.coil = round([0.5, 0.05, 0.2], black, [0, 0.22, 0], this.engine, 0.02);
    this.coil.userData.inspectionPart = 'ignition-coil';
    this.sparkPlug = mesh(
      new THREE.CylinderGeometry(0.018, 0.022, 0.12, 8),
      new THREE.MeshStandardMaterial({ color: '#71675a', roughness: 0.45, metalness: 0.65 }),
      [0.08, 0.19, 0.2],
      this.engine,
    );
    this.sparkPlug.userData.inspectionPart = 'spark-plug';
    this.tireGauge = round([0.07, 0.1, 0.035], new THREE.MeshStandardMaterial({ color: '#2f3538', roughness: 0.5, metalness: 0.4 }), [-1.17, 0.66, 1.08], this.group, 0.012);
    this.tireGauge.userData.inspectionPart = 'tire-gauge';
    this.tireGauge.visible = false;
    this.tireValves = [];
    this.wheels = [];
    for (const x of [-1.24, 1.21]) for (const side of [-1, 1]) {
      const wheel = createWheel(); wheel.position.set(x, 0.4, side * 0.84); if (side < 0) wheel.rotation.y = Math.PI;
      wheel.userData.inspectionPart = `${x < 0 ? 'front' : 'rear'}-wheel-${side > 0 ? 'left' : 'right'}`;
      this.group.add(wheel); this.wheels.push(wheel);
    }
    this.activeWheel = this.wheels[1]; // Referência da atividade de montagem original.
    this.hubLocal = new THREE.Vector3(-1.24, 0.4, 0.84);
    this.wheelStations = new Map();
    for (const wheel of this.wheels) {
      const hub = new THREE.Group(); hub.position.copy(wheel.position); hub.quaternion.copy(wheel.quaternion); this.group.add(hub);
      hub.userData.inspectionPart = wheel.userData.inspectionPart;
      cylinder(0.17, 0.065, metal, [0, 0, -0.025], hub).userData.inspectionPart = 'wheel-hub';
      cylinder(0.055, 0.11, metal, [0, 0, 0.03], hub).userData.inspectionPart = 'wheel-hub';
      round([0.09, 0.18, 0.09], paint('#7b7d70'), [0.155, 0.03, -0.02], hub, 0.025);
      cylinder(0.011, 0.04, metal, [0.07, 0.22, 0.19], hub, 8).userData.inspectionPart = 'tire-valve';
      const valveCap = round([0.022, 0.02, 0.022], black, [0.07, 0.22, 0.225], hub, 0.005);
      valveCap.userData.inspectionPart = 'tire-valve';
      this.tireValves.push(valveCap);
      this.wheelStations.set(wheel.userData.inspectionPart, { wheel, hub, valveCap, supports: [] });
    }
    this.hubGroup = this.wheelStations.get('front-wheel-left').hub;
    // Suporte fixo didático sob o eixo. Não é um elevador operável.
    this.wheelSupports = [];
    for (const x of [-1.24, 1.21]) for (const side of options.color ? [] : [-1, 1]) {
      const base = round([0.36, 0.045, 0.45], black, [x, 0.025, side * 0.5], this.group);
      const support = round([0.13, 0.31, 0.13], metal, [x, 0.2, side * 0.5], this.group);
      for (const object of [base, support]) { object.userData.inspectionPart = 'wheel-support'; this.wheelSupports.push(object); }
      this.wheelStations.get(`${x < 0 ? 'front' : 'rear'}-wheel-${side > 0 ? 'left' : 'right'}`).supports.push(base, support);
    }
    this.boltPositions = wheelBoltPositions();
    for (const station of this.wheelStations.values()) {
      station.bolts = createWheelBolts(station.wheel, this.boltPositions);
    }
    this.bolts = this.wheelStations.get('front-wheel-left').bolts;
    this.homeWheelPosition = this.activeWheel.position.clone();
    this.wiperLift = 0; this.wiperBladeVisible = true; this.wiperBladeNew = false;
    this.washerCapLift = 0; this.washerLevel = 0.35;
    this.coilLift = 0; this.plugVisible = true; this.plugNew = false;
    this.valveCapVisible = true; this.gaugeVisible = false; this.pressureChecked = false;
    this.applyServiceVisuals();
    this.hoodOpen = false;
    if (options.color) this.group.traverse(o => { if (o.isMesh) o.userData.static = true; });
    this.interior.traverse(o => { o.userData.static = false; });
  }
  setHood(open) { this.hoodOpen = open; }

  applyServiceVisuals() {
    this.wiper.position.y = 1.24 + this.wiperLift * 0.09;
    this.wiper.position.x = -0.935 - this.wiperLift * 0.02;
    for (const blade of this.wiperBlades) blade.visible = this.wiperBladeVisible;
    this.wiperBladeMaterial.color.set(this.wiperBladeNew ? '#2f3437' : '#6f7477');
    this.washerCap.position.y = 0.17 + this.washerCapLift;
    this.washerFluid.scale.y = this.washerLevel;
    this.washerFluid.position.y = -0.13 + 0.11 * this.washerLevel;
    this.coil.position.y = 0.22 + this.coilLift;
    this.sparkPlug.visible = this.plugVisible;
    this.sparkPlug.material.color.set(this.plugNew ? '#e2dccb' : '#71675a');
    this.wheelStations.get('front-wheel-left').valveCap.visible = this.valveCapVisible;
    this.tireGauge.visible = this.gaugeVisible;
    this.tireGauge.material.color.set(this.pressureChecked ? '#79c98a' : '#2f3538');
  }

  /** Estado visual das práticas de limpador, lavador, velas e calibragem. */
  applyServiceStep(job, step) {
    if (job === 'wiper') {
      this.wiperLift = step === 1 || step === 2 ? 1 : 0;
      this.wiperBladeVisible = step !== 2;
      this.wiperBladeNew = step >= 3;
    } else if (job === 'washer') {
      this.washerCapLift = step === 1 || step === 2 ? 0.06 : 0;
      this.washerLevel = step >= 3 ? 0.9 : 0.35;
    } else if (job === 'plugs') {
      this.coilLift = step === 1 || step === 2 ? 0.16 : 0;
      this.plugVisible = step !== 2;
      this.plugNew = step >= 3;
    } else if (job === 'pressure') {
      this.valveCapVisible = step === 0 || step >= 4;
      this.gaugeVisible = step >= 2 && step < 4;
      this.pressureChecked = step >= 3 && step < 4;
    }
    this.applyServiceVisuals();
  }

  resetServiceVisuals() {
    this.wiperLift = 0; this.wiperBladeVisible = true; this.wiperBladeNew = false;
    this.washerCapLift = 0; this.washerLevel = 0.35;
    this.coilLift = 0; this.plugVisible = true; this.plugNew = false;
    this.valveCapVisible = true; this.gaugeVisible = false; this.pressureChecked = false;
    this.applyServiceVisuals();
  }
  update(dt) {
    this.hood.rotation.z = THREE.MathUtils.damp(this.hood.rotation.z, this.hoodOpen ? -1.05 : 0, 8, dt);
    this.filterCover.position.y = THREE.MathUtils.damp(this.filterCover.position.y, 0.075 + this.filterCoverLift, 7, dt);
    this.filter.position.y = THREE.MathUtils.damp(this.filter.position.y, 0.045 + this.filterLift, 7, dt);
    this.lightTime += dt;
    this.headlightMaterial.emissiveIntensity = this.lightsOn ? 2.5 : 0.05;
    this.indicatorMaterial.emissiveIntensity = this.hazardsOn && Math.sin(this.lightTime * 8) > 0 ? 3 : 0;
  }
  get hubWorld() { this.group.updateMatrixWorld(true); return this.group.localToWorld(this.hubLocal.clone()); }
}
