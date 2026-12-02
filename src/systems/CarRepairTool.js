import * as THREE from 'three';
import { disposeObject3D } from '../utils/DisposeUtils.js';

const REACH = 4.5;
const SWING = {
  martelo: { time: 0.44, impact: 0.56 },
  chave: { time: 0.34, impact: 0.5 },
};
const BASE = {
  martelo: {
    position: new THREE.Vector3(0.18, -0.27, -0.6),
    rotation: new THREE.Euler(-1.04, 0.14, -0.22),
  },
  chave: {
    position: new THREE.Vector3(0.17, -0.24, -0.62),
    rotation: new THREE.Euler(-1.02, 0.16, -0.24),
  },
};

/** Ferramentas de funilaria em primeira pessoa: martelo de plancha e chave catraca. */
export class CarRepairTool {
  constructor(engine) {
    this.engine = engine;
    this.tool = null;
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
    this.models = { martelo: this.buildHammer(), chave: this.buildWrench() };
    for (const model of Object.values(this.models)) engine.camera.add(model);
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

  buildHammer() {
    const group = new THREE.Group();
    group.name = 'martelo de plancha em mãos';
    const steel = new THREE.MeshStandardMaterial({ color: '#8d9794', roughness: 0.36, metalness: 0.75 });
    const wood = new THREE.MeshStandardMaterial({ color: '#7a5535', roughness: 0.82, metalness: 0.05 });
    const dark = new THREE.MeshStandardMaterial({ color: '#262b2b', roughness: 0.85, metalness: 0.15 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.44, 8), wood);
    handle.position.y = 0.18;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.1, 8), dark);
    grip.position.y = -0.02;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.035, 8), steel);
    collar.position.y = 0.4;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.072, 0.21), steel);
    head.position.y = 0.43;
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.02), dark);
    face.position.set(0, 0.43, 0.104);
    group.add(handle, grip, collar, head, face);
    this.prepareModel(group, 'martelo');
    return group;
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
    this.prepareModel(group, 'chave');
    return group;
  }

  prepareModel(group, tool) {
    group.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = false;
    });
    group.position.copy(BASE[tool].position);
    group.rotation.copy(BASE[tool].rotation);
    group.scale.setScalar(1.3);
    group.visible = false;
  }

  canUse() {
    return this.equipped && Boolean(this.tool) && this.enabled && !this.engine.driving?.active;
  }

  select(tool) {
    if (!tool || !this.enabled) return;
    this.equip(tool);
  }

  equip(tool) {
    if (!tool) return;
    if (this.engine.driving?.active) {
      this.onMessage?.('Saia do carro (E) antes de pegar as ferramentas.');
      return;
    }
    if (this.equipped && this.tool === tool) {
      this.setEquipped(false);
      return;
    }
    this.tool = tool;
    this.setEquipped(true);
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
    this.onMessage?.(
      this.tool === 'martelo'
        ? 'Martelo de plancha na mão. Mire cada amassado cinza e clique 3 vezes, trabalhando das bordas para o centro.'
        : 'Chave catraca na mão. Clique na peça danificada para soltar os 3 parafusos; depois instale a peça nova no mesmo ponto.',
    );
  }

  refreshModels() {
    for (const [name, model] of Object.entries(this.models)) {
      model.visible = this.equipped && this.enabled && name === this.tool;
    }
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
    if (this.tool === 'martelo') {
      if (!driving.car.hasDentAt(pick.hit.point)) {
        this.onMessage?.('Mire a cabeça do martelo em um amassado cinza — a chapa lisa não precisa de plancha.');
        return;
      }
    } else if (!pick.component) {
      this.onMessage?.('Aponte a chave para a peça danificada indicada na placa de reparo.');
      return;
    } else if (pick.component.state === 'new') {
      this.onMessage?.(`${pick.component.label} já foi substituída. Falta: ${this.remainingHint(driving)}.`);
      return;
    }
    this.pending = pick;
    this.swinging = true;
    this.time = 0;
    this.impacted = false;
  }

  remainingHint(driving) {
    const hints = [];
    const dents = driving.car.dentCount();
    if (dents) hints.push(`${dents} amassado${dents > 1 ? 's' : ''} para planchar (1)`);
    const part = driving.car.components.find(component => component.state !== 'new');
    if (part) hints.push(`peça ${part.label.toLowerCase()} (2)`);
    return hints.join(' · ') || 'nada';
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
      return { hit, component };
    }
    return null;
  }

  impact() {
    const driving = this.engine.driving;
    this.onHit?.();
    const controls = this.engine.controls;
    if (controls) {
      controls.pitch = Math.max(-1.35, controls.pitch - 0.02);
      controls.applyRotation();
    }
    if (!driving || !this.pending) return;
    if (this.tool === 'martelo') this.impactHammer(driving);
    else this.impactWrench(driving);
    if (driving.car.needsRepair) return;
    this.setEquipped(false, true);
    driving.repair();
    this.onMessage?.('Serviço concluído: chapa planchada e peça substituída. O carro está liberado.');
  }

  impactHammer(driving) {
    const result = driving.car.hammerAt(this.pending.hit.point);
    if (!result) return;
    if (!result.removed) {
      this.onMessage?.(`Batida ${result.hits}/3 no amassado. Continue martelando das bordas para o centro.`);
      return;
    }
    this.onMessage?.(
      result.remaining === 0
        ? 'Último amassado alisado. Agora troque a peça danificada com a chave catraca (2).'
        : `Amassado alisado. Restam ${result.remaining} na lataria.`,
    );
  }

  impactWrench(driving) {
    const component = this.pending.component;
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
    if (!this.equipped || !enabled || !this.tool) {
      this.swinging = false;
      this.time = 0;
      return;
    }
    const model = this.models[this.tool];
    this.sway += dt;
    let pitch = 0;
    let lift = 0;
    let push = 0;
    let twist = 0;
    if (this.swinging) {
      this.time += dt;
      const timing = SWING[this.tool];
      const p = Math.min(1, this.time / timing.time);
      if (this.tool === 'martelo') {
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
      } else {
        const k = Math.sin(p * Math.PI);
        pitch = 0.16 * k;
        push = 0.05 * k;
        twist = 0.95 * k;
      }
      if (!this.impacted && p >= timing.impact) {
        this.impacted = true;
        this.impact();
      }
      if (p >= 1) {
        this.swinging = false;
        this.time = 0;
      }
    }
    const base = BASE[this.tool];
    model.position.set(
      base.position.x,
      base.position.y + lift + Math.sin(this.sway * 1.7) * 0.004,
      base.position.z + push,
    );
    model.rotation.set(base.rotation.x + pitch, base.rotation.y + twist, base.rotation.z);
  }

  dispose() {
    this.abort.abort();
    this.down = null;
    for (const model of Object.values(this.models)) {
      this.engine.camera.remove(model);
      disposeObject3D(model);
    }
  }
}
