import * as THREE from 'three';
import { disposeObject3D } from '../utils/DisposeUtils.js';

const SWING_TIME = 0.44;
const IMPACT_AT = 0.56;
const HITS_TO_REPAIR = 3;
const REACH = 4.5;
const BASE_POSITION = new THREE.Vector3(0.17, -0.24, -0.62);
const BASE_ROTATION = new THREE.Euler(-1.02, 0.16, -0.24);

/** Chave de roda em primeira pessoa: tecla 1 equipa, clique na lataria martela três vezes. */
export class CarRepairTool {
  constructor(engine) {
    this.engine = engine;
    this.equipped = false;
    this.enabled = false;
    this.hits = 0;
    this.swinging = false;
    this.time = 0;
    this.impacted = false;
    this.sway = 0;
    this.down = null;
    this.onMessage = null;
    this.onHit = null;
    this.raycaster = new THREE.Raycaster();
    this.center = new THREE.Vector2(0, 0);
    this.abort = new AbortController();
    this.wrench = this.buildWrench();
    engine.camera.add(this.wrench);
    if (!engine.camera.parent) engine.scene.add(engine.camera);
    const surfaces = [engine.renderer.domElement];
    const lookZone = globalThis.document?.getElementById?.('look-zone');
    if (lookZone) surfaces.push(lookZone);
    const options = { signal: this.abort.signal };
    for (const surface of surfaces) {
      surface.addEventListener(
        'pointerdown',
        event => {
          if (event.button !== 0 || event.isPrimary === false) return;
          this.down = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        },
        options,
      );
      surface.addEventListener(
        'pointermove',
        event => {
          const down = this.down;
          if (!down || down.id !== event.pointerId) return;
          if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) down.moved = true;
        },
        options,
      );
      surface.addEventListener(
        'pointerup',
        event => {
          const down = this.down;
          this.down = null;
          if (!down || down.moved || down.id !== event.pointerId || !this.canUse()) return;
          this.strike();
        },
        options,
      );
      surface.addEventListener('pointercancel', () => (this.down = null), options);
    }
  }

  buildWrench() {
    const group = new THREE.Group();
    group.name = 'chave de roda em mãos';
    const steel = new THREE.MeshStandardMaterial({ color: '#9aa3a0', roughness: 0.34, metalness: 0.78 });
    const dark = new THREE.MeshStandardMaterial({ color: '#262b2b', roughness: 0.82, metalness: 0.2 });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.6, 10), steel);
    bar.position.y = 0.06;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.05, 10), steel);
    collar.position.y = 0.345;
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.09, 12), dark);
    socket.position.y = 0.4;
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.26, 8), steel);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.y = -0.14;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10), dark);
    grip.position.y = -0.27;
    group.add(bar, collar, socket, crossbar, grip);
    group.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = false;
    });
    group.position.copy(BASE_POSITION);
    group.rotation.copy(BASE_ROTATION);
    group.scale.setScalar(1.3);
    group.visible = false;
    return group;
  }

  canUse() {
    return this.equipped && this.enabled && !this.engine.driving?.active;
  }

  setEquipped(value, silent = false) {
    this.equipped = value;
    this.hits = 0;
    this.swinging = false;
    this.time = 0;
    this.wrench.visible = value && this.enabled;
    if (silent) return;
    this.onMessage?.(
      value
        ? 'Chave de roda na mão. Clique na lataria amassada para martelar três vezes.'
        : 'Chave de roda guardada.',
    );
  }

  toggle() {
    if (this.engine.driving?.active) {
      this.onMessage?.('Saia do carro (E) antes de pegar a chave de roda.');
      return;
    }
    if (!this.enabled) return;
    this.setEquipped(!this.equipped);
  }

  strike() {
    if (!this.canUse() || this.swinging) return;
    const driving = this.engine.driving;
    if (!driving?.needsRepair) {
      this.onMessage?.('O carro está inteiro. Não há amassado para martelar.');
      return;
    }
    if (!this.pickCar()) return;
    this.swinging = true;
    this.time = 0;
    this.impacted = false;
  }

  pickCar() {
    const car = this.engine.driving?.car;
    if (!car) return null;
    const camera = this.engine.camera;
    camera.updateMatrixWorld();
    car.group.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.center, camera);
    const hits = this.raycaster.intersectObject(car.group, true);
    for (const hit of hits) {
      let visible = true;
      for (let node = hit.object; node; node = node.parent) if (!node.visible) visible = false;
      if (!visible) continue;
      if (hit.distance <= REACH) return hit;
      this.onMessage?.('Aproxime-se do carro para alcançar o amassado com a chave de roda.');
      return null;
    }
    return null;
  }

  impact() {
    const driving = this.engine.driving;
    if (!driving?.needsRepair) {
      this.swinging = false;
      return;
    }
    driving.car.hammerDent();
    this.hits += 1;
    this.onHit?.();
    const controls = this.engine.controls;
    if (controls) {
      controls.pitch = Math.max(-1.35, controls.pitch - 0.02);
      controls.applyRotation();
    }
    if (this.hits < HITS_TO_REPAIR) return;
    this.hits = 0;
    this.equipped = false;
    this.wrench.visible = false;
    driving.repair();
  }

  update(dt, enabled = false) {
    this.enabled = enabled;
    if (this.engine.driving?.active && this.equipped) this.setEquipped(false, true);
    const visible = this.equipped && enabled;
    this.wrench.visible = visible;
    if (!visible) {
      this.swinging = false;
      this.time = 0;
      return;
    }
    this.sway += dt;
    let pitch = 0;
    let lift = 0;
    let push = 0;
    let twist = 0;
    if (this.swinging) {
      this.time += dt;
      const p = Math.min(1, this.time / SWING_TIME);
      if (p < 0.42) {
        const k = Math.sin(((p / 0.42) * Math.PI) / 2);
        pitch = 1.1 * k;
        lift = 0.1 * k;
        push = 0.05 * k;
      } else if (p < 0.58) {
        const k = (p - 0.42) / 0.16;
        const e = k * k;
        pitch = 1.1 - 1.15 * e;
        lift = 0.1 - 0.22 * e;
        push = 0.05 - 0.18 * e;
      } else {
        const k = (p - 0.58) / 0.42;
        const e = 1 - (1 - k) ** 3;
        pitch = -0.05 * (1 - e);
        lift = -0.12 * (1 - e);
        push = -0.13 * (1 - e);
      }
      twist = Math.sin(p * Math.PI) * 0.3;
      if (!this.impacted && p >= IMPACT_AT) {
        this.impacted = true;
        this.impact();
      }
      if (p >= 1) {
        this.swinging = false;
        this.time = 0;
      }
    }
    this.wrench.position.set(
      BASE_POSITION.x,
      BASE_POSITION.y + lift + Math.sin(this.sway * 1.7) * 0.004,
      BASE_POSITION.z + push,
    );
    this.wrench.rotation.set(BASE_ROTATION.x + pitch, BASE_ROTATION.y, BASE_ROTATION.z + twist);
  }

  dispose() {
    this.abort.abort();
    this.down = null;
    this.engine.camera.remove(this.wrench);
    disposeObject3D(this.wrench);
  }
}
