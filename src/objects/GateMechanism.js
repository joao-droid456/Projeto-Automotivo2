import * as THREE from 'three';

/** Volante de acionamento de um dos lados do vão: gira para abrir ou fechar o portão. */
export class GateMechanism {
  constructor(gate, materials, collision, side = 'inside') {
    this.gate = gate;
    this.side = side;
    const outward = side === 'outside' ? 1 : -1;
    this.data = {
      id: side === 'outside' ? 'mecanismo-do-portao-externo' : 'mecanismo-do-portao',
      name: side === 'outside' ? 'Acionamento externo do portão' : 'Acionamento do portão',
      type: 'gate',
    };
    const config = gate.config;
    const x = config.x + config.width / 2 + 0.72;
    const z = config.z + outward * 0.45;
    this.group = new THREE.Group();
    this.group.name = this.data.id;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = side === 'outside' ? Math.PI : 0;
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
    const part = (name, size, position, material, parent = this.group) => {
      const mesh = new THREE.Mesh(boxGeometry, material);
      mesh.name = name;
      mesh.scale.set(...size);
      mesh.position.set(...position);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    part('base do acionamento', [0.36, 0.05, 0.36], [0, 0.025, 0], materials.dark);
    part('coluna do acionamento', [0.11, 1.4, 0.11], [0, 0.72, 0], materials.steel);
    part('caixa do acionamento', [0.3, 0.26, 0.16], [0, 1.45, -0.12], materials.gate);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 12), materials.metal);
    shaft.name = 'eixo do volante';
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0, 1.45, -0.24);
    this.group.add(shaft);
    this.wheel = new THREE.Group();
    this.wheel.name = 'volante do portão';
    this.wheel.position.set(0, 1.45, -0.3);
    this.group.add(this.wheel);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 20), materials.metal);
    rim.castShadow = rim.receiveShadow = true;
    this.wheel.add(rim);
    for (const rotation of [0, Math.PI / 2]) {
      const spoke = new THREE.Mesh(boxGeometry, materials.metal);
      spoke.scale.set(0.3, 0.032, 0.032);
      spoke.rotation.z = rotation;
      spoke.castShadow = spoke.receiveShadow = true;
      this.wheel.add(spoke);
    }
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 8), materials.dark);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0.13, 0, -0.05);
    this.wheel.add(handle);
    this.anchor = new THREE.Vector3(x, 1.45, z + outward * 0.3);
    this.outline = new THREE.BoxHelper(this.group, '#d2ac57');
    this.outline.visible = false;
    collision.addBox(x, z, 0.34, 0.34, this.data.id);
  }

  get available() {
    return !this.gate.moving;
  }

  get actionLabel() {
    return this.gate.isOpen
      ? 'E / tocar · Girar o volante e fechar o portão'
      : 'E / tocar · Girar o volante e abrir o portão';
  }

  setHighlight(value) {
    this.outline.visible = Boolean(value) && this.available;
    if (this.outline.visible) this.outline.update();
  }

  activate() {
    return this.gate.toggle();
  }

  update() {
    this.wheel.rotation.z = -this.gate.progress * Math.PI * 6;
  }
}
