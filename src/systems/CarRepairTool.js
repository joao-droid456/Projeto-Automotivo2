import * as THREE from 'three';
import { disposeObject3D } from '../utils/DisposeUtils.js';

const REACH = 4.5;
const SWING_DURATION = 0.22;
const SWING_CONTACT = 0.32;
const BASE = {
  position: new THREE.Vector3(0.17, -0.24, -0.62),
  rotation: new THREE.Euler(-1.02, 0.16, -0.24),
};

/** Chave catraca em primeira pessoa para lanternas e retrovisores. */
export class CarRepairTool {
  constructor(engine) {
    this.engine = engine;
    this.equipped = false;
    this.enabled = false;
    this.swinging = false;
    this.time = 0;
    this.impacted = false;
    this.pending = null;
    this.sway = 0;
    this.down = null;
    this.onMessage = null;
    this.onHit = null;
    this.raycaster = new THREE.Raycaster();
    this.center = new THREE.Vector2(0, 0);
    this.abort = new AbortController();
    this.model = this.buildWrench();
    engine.camera.add(this.model);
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
    group.name = 'chave catraca em mãos';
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
    group.position.copy(BASE.position);
    group.rotation.copy(BASE.rotation);
    group.scale.setScalar(1.3);
    group.visible = false;
    return group;
  }

  canUse() {
    const immersive = this.engine.vr?.active && this.engine.vr.mode !== 'phone';
    return this.equipped && this.enabled && !this.engine.driving?.active && !immersive;
  }

  equip() {
    if (this.engine.driving?.active) {
      this.onMessage?.('Saia do carro (E) antes de pegar as ferramentas.');
      return;
    }
    this.setEquipped(!this.equipped);
  }

  setEquipped(value, silent = false) {
    this.equipped = value;
    this.swinging = false;
    this.time = 0;
    this.pending = null;
    this.refreshModels();
    if (silent) return;
    if (!value) {
      this.onMessage?.('Ferramenta guardada.');
      return;
    }
    this.onMessage?.('Chave catraca na mão. Mire na lanterna traseira ou no retrovisor e clique para soltar as fixações.');
  }

  refreshModels() {
    this.model.visible = this.equipped && this.enabled && !(this.engine.vr?.active && this.engine.vr.mode !== 'phone');
  }

  strike() {
    if (!this.canUse() || this.swinging) return;
    const driving = this.engine.driving;
    if (!driving?.needsRepair) {
      this.onMessage?.('O carro está inteiro. Não há dano para reparar.');
      return;
    }
    const pick = this.pickCar();
    if (!pick) return;
    const { component } = pick;
    if (!component || component.kind === 'farol') {
      this.onMessage?.('A chave serve para lanternas traseiras e retrovisores. Use E para a prática de lataria e faróis.');
      return;
    }
    if (component.state === 'new') {
      this.onMessage?.(`A troca de ${component.label.toLowerCase()} já foi concluída.`);
      return;
    }
    this.pending = component;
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
      if (hit.distance > REACH) {
        this.onMessage?.('Aproxime-se do carro para alcançar o dano com a ferramenta.');
        return null;
      }
      let component = null;
      for (let node = hit.object; node && node !== car.group; node = node.parent) {
        if (node.userData.repairPart) {
          component = node.userData.repairPart;
          break;
        }
      }
      return { component };
    }
    return null;
  }

  impact() {
    const driving = this.engine.driving;
    this.onHit?.();
    if (!driving || !this.pending) return;
    this.impactWrench(driving);
    if (!driving.car.components.some(part => part.kind !== 'farol' && part.state !== 'new')) {
      this.setEquipped(false, true);
    }
    if (!driving.car.needsRepair) driving.repair();
  }

  impactWrench(driving) {
    const component = this.pending;
    if (!component) return;
    if (component.state === 'damaged') {
      const result = driving.car.loosenBolt(component);
      if (!result) return;
      this.onMessage?.(
        result.state === 'removed'
          ? `${component.label} solta: os 3 parafusos saíram. Clique no vão para instalar a peça nova.`
          : `${component.label}: parafuso ${result.bolts}/3 solto. Solte sempre em cruz.`,
      );
      return;
    }
    if (component.state === 'removed') {
      const result = driving.car.installBolt(component);
      if (!result) return;
      this.onMessage?.(
        result.state === 'new'
          ? `${component.label} nova instalada e presa em cruz. Confira o funcionamento antes de fechar o serviço.`
          : `${component.label}: parafuso ${result.bolts}/3 apertado em cruz.`,
      );
    }
  }

  update(dt, enabled = false) {
    this.enabled = enabled;
    if (this.engine.driving?.active && this.equipped) this.setEquipped(false, true);
    this.refreshModels();
    if (!this.canUse()) {
      this.swinging = false;
      this.time = 0;
      return;
    }
    this.sway += dt;
    let pitch = 0;
    let push = 0;
    let twist = 0;
    if (this.swinging) {
      this.time += dt;
      const p = Math.min(1, this.time / SWING_DURATION);
      const k = Math.sin(p * Math.PI);
      pitch = 0.16 * k;
      push = 0.05 * k;
      twist = 0.95 * k;
      if (!this.impacted && p >= SWING_CONTACT) {
        this.impacted = true;
        this.impact();
      }
      if (p >= 1) {
        this.swinging = false;
        this.time = 0;
      }
    }
    this.model.position.set(
      BASE.position.x,
      BASE.position.y + Math.sin(this.sway * 1.7) * 0.004,
      BASE.position.z + push,
    );
    this.model.rotation.set(BASE.rotation.x + pitch, BASE.rotation.y + twist, BASE.rotation.z);
  }

  dispose() {
    this.abort.abort();
    this.down = null;
    this.engine.camera.remove(this.model);
    disposeObject3D(this.model);
  }
}
