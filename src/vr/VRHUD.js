import {
  Euler,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  Texture,
  Vector3,
} from 'three';

export function createHUDTexture(text, { accent = '#f2c46d', background = 'rgba(13, 23, 31, 0.9)' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const context = canvas.getContext('2d');
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = accent;
  context.fillRect(0, 0, 8, canvas.height);
  context.fillStyle = '#f4f7f8';
  context.font = '600 84px Arial, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width - 48);
  const texture = new Texture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class VRHUD {
  constructor(camera, { textureFactory = createHUDTexture, onAction = () => {} } = {}) {
    this.camera = camera;
    this.textureFactory = textureFactory;
    this.onAction = onAction;
    this.root = new Group();
    this.root.name = 'vr-spatial-menu';
    this.root.visible = false;
    this.euler = new Euler();
    this.worldPosition = new Vector3();
    this.status = this.createSprite('VR', [0, -0.7, 0], [1.55, 0.25, 1]);
    this.recenter = this.createSprite('Centralizar', [-0.46, -0.39, 0], [0.82, 0.24, 1]);
    this.exit = this.createSprite('Sair', [0.46, -0.39, 0], [0.65, 0.24, 1]);
    this.reticle = new Mesh(
      new RingGeometry(0.008, 0.011, 32),
      new MeshBasicMaterial({
        color: '#ffffff',
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.reticle.position.set(0, 0, -2);
    this.reticle.renderOrder = 1000;
    this.reticle.name = 'vr-reticle';
    this.reticle.visible = false;
    camera.add(this.reticle);
    this.buttons = new Map([
      ['recenter', this.recenter],
      ['exit', this.exit],
    ]);
    this.root.add(this.status, this.recenter, this.exit);
  }
  createSprite(text, position, scale, options) {
    // Quads reais: a mesma orientação para os dois olhos; sem billboarding por olho.
    const mesh = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({
        map: this.textureFactory(text, options),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    mesh.position.fromArray(position);
    mesh.scale.fromArray(scale);
    mesh.renderOrder = 1000;
    mesh.userData.baseScale = mesh.scale.clone();
    return mesh;
  }
  anchor(scene, camera = this.camera) {
    camera.updateWorldMatrix(true, false);
    camera.getWorldPosition(this.worldPosition);
    camera.getWorldQuaternion(this.root.quaternion);
    this.euler.setFromQuaternion(this.root.quaternion, 'YXZ');
    this.root.rotation.set(0, this.euler.y, 0);
    this.root.position.set(0, 0, -2).applyQuaternion(this.root.quaternion).add(this.worldPosition);
    scene.add(this.root);
    this.root.updateMatrixWorld(true);
  }
  setVisible(visible) {
    this.root.visible = Boolean(visible);
    this.reticle.visible = Boolean(visible);
  }
  setStatus(text) {
    if (this.statusText === text) return;
    this.statusText = text;
    const previous = this.status.material.map;
    this.status.material.map = this.textureFactory(text);
    this.status.material.needsUpdate = true;
    previous?.dispose();
  }
  setFocused(id) {
    for (const [key, mesh] of this.buttons) {
      mesh.scale.copy(mesh.userData.baseScale);
      if (key === id) mesh.scale.multiplyScalar(1.06);
    }
  }
  pick(raycaster) {
    if (!this.root.visible) return null;
    const hits = raycaster.intersectObjects([...this.buttons.values()], false);
    if (!hits.length) return null;
    for (const [id, mesh] of this.buttons) if (mesh === hits[0].object) return id;
    return null;
  }
  trigger(id) {
    if (this.buttons.has(id)) this.onAction(id);
  }
  dispose() {
    this.root.removeFromParent();
    this.reticle.removeFromParent();
    for (const mesh of [this.reticle, this.status, this.recenter, this.exit]) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    this.buttons.clear();
  }
}
