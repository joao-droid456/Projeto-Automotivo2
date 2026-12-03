import * as THREE from 'three';
import { GuidedCarRepair } from '../education/GuidedCarRepair.js';
import { disposeObject3D } from '../utils/DisposeUtils.js';

const ACTIVE_COLOR = '#f3c86a';
const SECURED_COLOR = '#98b5bf';
const BODY = 'lataria';
const TRANSFER_TIME = 0.35;

function assembly(meshes) {
  const group = new THREE.Group();
  for (const mesh of meshes) {
    const copy = new THREE.Mesh(mesh.geometry.clone(), mesh.material.clone());
    copy.position.copy(mesh.position);
    copy.quaternion.copy(mesh.quaternion);
    group.add(copy);
  }
  return group;
}

function handle(geometry, target) {
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: SECURED_COLOR, roughness: 0.55 }),
  );
  mesh.userData.repairTarget = target;
  return mesh;
}

/** Usa a seleção e a câmera da inspeção para trabalhar nas peças do próprio carro. */
export class CarRepairSession {
  constructor(inspection, { car, complete, equipWrench }) {
    Object.assign(this, { inspection, car, complete, equipWrench });
    this.activity = new GuidedCarRepair(car);
    this.headlights = [...this.activity.headlights.keys()];
    this.tested = new Map();
  }

  open() {
    this.selectJob(this.car.dentCount() || !this.headlights.length ? BODY : 'farol-0');
  }

  selectJob(id) {
    if (this.animation) return;
    this.job = id;
    this.feedback = '';
    this.clearRig();
    this.part = this.headlights.find((_, index) => id === `farol-${index}`);
    if (this.part) {
      if (this.part.state !== 'new') this.buildRig(this.part);
      this.focusHeadlight(this.part);
    } else {
      this.focusDent();
    }
    this.sync();
  }

  focus(point, normal, object, distance) {
    const { camera, orbit } = this.inspection;
    orbit.target.copy(object.localToWorld(point));
    camera.position
      .copy(orbit.target)
      .addScaledVector(normal.transformDirection(object.matrixWorld), distance / Math.min(1, camera.aspect));
    orbit.update();
  }

  focusDent() {
    const dent = this.car.dentPool.find(mesh => mesh.visible);
    if (!dent) return;
    const direction = dent.userData.normal.clone();
    direction.y = 0.26;
    this.focus(dent.position.clone(), direction, this.car.dents, 1.9);
  }

  focusHeadlight(part) {
    this.focus(
      part.group.position.clone().add(new THREE.Vector3(-0.32, -0.06, part.side * 0.18)),
      new THREE.Vector3(-1, 0.33, part.side * 0.2),
      this.car.partsGroup,
      2.2,
    );
  }

  buildRig(part) {
    const root = new THREE.Group();
    root.position.copy(part.group.position);
    this.car.partsGroup.add(root);

    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.04, 1.13),
      new THREE.MeshStandardMaterial({ color: '#25323c', roughness: 0.8 }),
    );
    tray.position.set(-0.63, -0.39, part.side * 0.32);
    const removedPosition = new THREE.Vector3(-0.63, -0.28, -part.side * 0.02);
    const sparePosition = new THREE.Vector3(-0.63, -0.28, part.side * 0.58);
    const removed = assembly(part.broken);
    removed.rotation.z = part.group.rotation.z;
    const spare = assembly(part.fresh);
    spare.children.forEach(mesh => {
      mesh.userData.repairTarget = { action: 'collect' };
    });
    const connector = handle(new THREE.BoxGeometry(0.095, 0.06, 0.07), { action: 'connector' });
    connector.position.set(-0.08, 0.22, -part.side * 0.12);
    const fasteners = [-0.19, 0.19].map((z, index) => {
      const mesh = handle(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 6), { action: 'fastener', index });
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set(-0.09, 0.105, z);
      return mesh;
    });
    root.add(tray, removed, spare, connector, ...fasteners);
    this.rig = { root, tray, removed, removedPosition, spare, sparePosition, connector, fasteners };
  }

  partFromHit(object) {
    if (object.parent === this.car.dents) {
      return {
        object,
        name: 'Amassado na lataria',
        description: 'Clique para aplicar pressão gradual.',
        action: 'dent',
      };
    }
    const component = object.userData.repairPart;
    if (this.activity.headlights.has(component)) {
      const action = object === component.socket ? 'seat' : 'remove';
      const description =
        component.state === 'new'
          ? 'Conjunto substituído e testado.'
          : action === 'seat'
            ? 'Alojamento do conjunto.'
            : 'Conjunto do farol.';
      return { object, name: component.label, description, action, component };
    }
    const target = object.userData.repairTarget;
    if (!target) return null;
    const name = {
      collect: 'Farol de reposição',
      connector: 'Conector do chicote',
      fastener: 'Fixador do farol',
    };
    const description = {
      collect: 'Peça compatível com este lado.',
      connector: 'Plugue elétrico com trava.',
      fastener: 'Fixação trabalhada com chave de soquete.',
    };
    return { ...target, object, name: name[target.action], description: description[target.action] };
  }

  selectPart(target) {
    if (this.animation) return;
    if (target.action === 'dent') {
      const result = this.car.repairDent(target.object);
      if (!result) return;
      this.job = BODY;
      this.part = null;
      this.clearRig();
      if (result === 'complete') this.complete();
      this.feedback =
        result === 'complete'
          ? 'Contorno recuperado. Compare a região com a chapa ao redor.'
          : 'A marca diminuiu. Faça mais uma correção leve na mesma região.';
      this.sync();
      return;
    }
    if (target.component && target.component !== this.part) {
      this.selectJob(`farol-${this.headlights.indexOf(target.component)}`);
      return;
    }
    if (!this.part || this.part.state === 'new') return;
    const step = this.activity.step(this.part);
    const action =
      target.action === 'connector'
        ? step.finished.has('seat')
          ? 'connect'
          : 'disconnect'
        : target.action === 'fastener'
          ? step.finished.has('seat')
            ? 'tighten'
            : 'loosen'
          : target.action;
    this.act(action, target.index);
  }

  panelAction(action) {
    if (action === 'focus-dent') this.focusDent();
    else if (action === 'wrench') this.equipWrench?.();
    else this.act(action);
  }

  act(action, index) {
    if (!this.part || this.part.state === 'new' || this.animation) return;
    const step = this.activity.step(this.part);
    if (!this.activity.act(this.part, action, index)) {
      this.feedback = 'Siga a etapa indicada antes de mexer neste ponto.';
      this.sync();
      return;
    }
    this.feedback =
      step.id === this.activity.step(this.part).id
        ? 'Fixador trabalhado. Clique no outro para concluir a etapa.'
        : `${step.title} · etapa concluída.`;
    if (action === 'remove') {
      this.animate(this.rig.removed, new THREE.Vector3(), this.rig.removedPosition);
    } else if (action === 'seat') {
      this.animate(this.rig.spare, this.rig.spare.position.clone(), new THREE.Vector3());
    } else if (action === 'test') {
      this.car.replaceHeadlight(this.part);
      for (const mesh of this.part.fresh) {
        if (!mesh.material.emissive.getHex()) continue;
        this.tested.set(mesh.material, mesh.material.emissiveIntensity);
        mesh.material.emissiveIntensity = 3;
      }
      this.complete();
    }
    this.sync();
  }

  animate(object, from, to) {
    object.position.copy(from);
    this.animation = { object, from, to, elapsed: 0 };
  }

  update(dt) {
    if (!this.animation) return;
    const animation = this.animation;
    animation.elapsed += dt;
    const t = THREE.MathUtils.smoothstep(animation.elapsed, 0, TRANSFER_TIME);
    animation.object.position.lerpVectors(animation.from, animation.to, t);
    if (t === 1) {
      this.animation = null;
      this.sync();
    }
  }

  sync() {
    const { panel } = this.inspection;
    const dents = this.car.dentCount();
    const step = this.part && this.activity.step(this.part);
    for (const part of this.headlights) {
      if (part.state === 'new') continue;
      const { finished } = this.activity.step(part);
      const moving = part === this.part && Boolean(this.animation);
      if (finished.has('seat')) part.group.rotation.z = 0;
      part.socket.visible = finished.has('remove') && (!finished.has('seat') || moving);
      for (const mesh of part.broken) mesh.visible = !finished.has('remove');
      for (const mesh of part.fresh) {
        mesh.visible = finished.has('seat') && !moving;
      }
    }
    if (this.rig && step) this.syncRig(step);
    const jobs = [
      { id: BODY, label: dents ? `Lataria (${dents})` : 'Lataria em ordem' },
      ...this.headlights.map((part, index) => ({
        id: `farol-${index}`,
        label: `${part.label}${part.state === 'new' ? ' · pronto' : ''}`,
      })),
    ];
    panel.practices?.(jobs, this.job, 'REPAROS');
    const actions = [];
    if (!step && dents) actions.push({ id: 'focus-dent', label: 'Localizar um amassado' });
    if (step?.id === 'isolate') actions.push({ id: 'isolate', label: 'Desligar luzes e ignição' });
    if (step?.id === 'test') actions.push({ id: 'test', label: 'Acender luz de teste' });
    if (this.car.components.some(part => part.kind !== 'farol' && part.state !== 'new')) {
      actions.push({ id: 'wrench', label: 'Lanternas e retrovisores · pegar catraca' });
    }
    const bodyInstruction = dents
      ? 'Clique em cada amassado. Com a pintura intacta, a haste simula pressão leve por trás da chapa. Observe a marca diminuir antes de clicar novamente.'
      : 'Confira a superfície da chapa ao girar o carro.';
    panel.part?.(
      { name: step?.title ?? 'Lataria', description: step?.instruction ?? bodyInstruction },
      actions,
      this.feedback,
    );
    panel.status(
      step && step.id !== 'complete'
        ? `${this.part.label} · etapa ${step.number} de ${step.total}`
        : this.car.needsRepair
          ? 'Clique nas áreas danificadas. Arraste o fundo para girar.'
          : 'Reparo concluído. O carro pode voltar à pista.',
    );
  }

  syncRig({ id, finished, fasteners }) {
    const { tray, removed, removedPosition, spare, sparePosition, connector, fasteners: bolts } = this.rig;
    const complete = id === 'complete';
    tray.visible = !complete;
    removed.visible = finished.has('remove') && !complete;
    spare.visible = (!finished.has('seat') || this.animation?.object === spare) && !complete;
    if (this.animation?.object !== removed) removed.position.copy(removedPosition);
    if (this.animation?.object !== spare) {
      spare.position.copy(sparePosition);
      if (finished.has('collect')) spare.position.y += 0.055;
    }
    connector.visible = finished.has('isolate') && !complete;
    connector.position.x = finished.has('disconnect') && !finished.has('connect') ? -0.16 : -0.08;
    connector.material.color.set(id === 'disconnect' || id === 'connect' ? ACTIVE_COLOR : SECURED_COLOR);
    bolts.forEach((bolt, index) => {
      const loose = finished.has('loosen') || (id === 'loosen' && fasteners.has(index));
      const restored = finished.has('tighten') || (id === 'tighten' && fasteners.has(index));
      bolt.visible = finished.has('disconnect') && !complete;
      bolt.position.x = loose && !restored ? -0.16 : -0.09;
      const next = (id === 'loosen' || id === 'tighten') && !fasteners.has(index);
      bolt.material.color.set(next ? ACTIVE_COLOR : SECURED_COLOR);
    });
    for (const mesh of spare.children) {
      mesh.material.emissiveIntensity = id === 'collect' ? 0.95 : 0.55;
    }
  }

  clearRig() {
    if (!this.rig) return;
    this.rig.root.removeFromParent();
    disposeObject3D(this.rig.root);
    this.rig = null;
  }

  dispose() {
    this.animation = null;
    this.clearRig();
    for (const part of this.headlights) this.car.applyPartState(part);
    for (const [material, intensity] of this.tested) material.emissiveIntensity = intensity;
  }
}
