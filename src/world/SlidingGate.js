import * as THREE from 'three';

const MOVE_TIME = 2.4;
const CLEAR_AT = 0.9;
const BLOCK_AT = 0.2;

/** Portão de correr do vão de saída: abre e fecha deslizando sobre a parede leste. */
export class SlidingGate {
  constructor({ gate, materials, collision, parent }) {
    this.config = gate;
    this.closedX = gate.x;
    this.openX = gate.x + gate.width + 0.12;
    this.z = gate.z - 0.16;
    this.progress = 0;
    this.target = 0;
    this.moving = false;
    this.onOpened = null;
    this.onClosed = null;
    this.group = new THREE.Group();
    this.group.name = 'portão de correr';
    this.group.position.set(this.closedX, 0, this.z);
    parent.add(this.group);
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const part = (name, size, position, material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.scale.set(...size);
      mesh.position.set(...position);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.static = false;
      this.group.add(mesh);
      return mesh;
    };
    part('folha do portão', [gate.width, gate.height, 0.09], [0, gate.height / 2, 0], materials.gate);
    const slats = [];
    for (let x = -gate.width / 2 + 0.0375; x < gate.width / 2; x += 0.075) slats.push(x);
    this.instance('ripas do portão', slats.map(x => ({
      position: [x, gate.height / 2, -0.055], scale: [0.016, gate.height, 0.025],
    })), materials.frame);
    this.instance('travessas do portão', [0.05, gate.height * 0.45, gate.height].map(y => ({
      position: [0, y, -0.07], scale: [gate.width + 0.1, 0.07, 0.05],
    })), materials.frame);
    this.instance('roldanas do portão', [-1, 1].map(side => ({
      position: [side * (gate.width / 2 - 0.3), gate.height + 0.04, -0.02], scale: [0.1, 0.1, 0.1],
    })), materials.metal);
    this.collider = collision.addBox(gate.x, this.z, gate.width, 0.2, 'portão de saída');
  }

  instance(name, items, material) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, items.length);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.static = false;
    const dummy = new THREE.Object3D();
    items.forEach(({ position, scale }, i) => {
      dummy.position.set(...position);
      dummy.scale.set(...scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    return mesh;
  }

  get isOpen() {
    return this.progress >= 1;
  }

  get isClosed() {
    return this.progress <= 0;
  }

  open() {
    return this.start(1);
  }

  close() {
    return this.start(0);
  }

  toggle() {
    const closing = this.target === 1 || this.progress >= 1;
    const started = closing ? this.close() : this.open();
    return started ? (closing ? 'close' : 'open') : false;
  }

  start(target) {
    if (this.moving) return false;
    if (this.progress === target) return false;
    this.target = target;
    this.moving = true;
    return true;
  }

  // Fora da faixa do portão o recorte por área esconde um dos lados; a folha
  // aberta exporia o vazio, então ela volta a fechar sozinha.
  auto(area) {
    if (area === 'both') return false;
    return this.close();
  }

  update(dt) {
    if (!this.moving) return;
    const step = dt / MOVE_TIME;
    this.progress = this.target === 1
      ? Math.min(1, this.progress + step)
      : Math.max(0, this.progress - step);
    const eased = this.progress * this.progress * (3 - 2 * this.progress);
    this.group.position.x = this.closedX + (this.openX - this.closedX) * eased;
    if (this.progress >= CLEAR_AT) this.collider.enabled = false;
    else if (this.progress <= BLOCK_AT) this.collider.enabled = true;
    if (this.progress !== this.target) return;
    this.moving = false;
    if (this.target === 1) this.onOpened?.();
    else this.onClosed?.();
  }
}
