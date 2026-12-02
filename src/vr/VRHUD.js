import { Group, SRGBColorSpace, Sprite, SpriteMaterial, Texture } from 'three';

export function createHUDTexture(text, { accent = '#f2c46d', background = 'rgba(13, 23, 31, 0.88)' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = 'rgba(255,255,255,0.32)';
  context.lineWidth = 3;
  context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
  context.fillStyle = accent;
  context.fillRect(0, 0, 10, canvas.height);
  context.fillStyle = '#f4f7f8';
  context.font = '600 42px Arial, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, canvas.width / 2 + 5, canvas.height / 2 + 2, canvas.width - 42);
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
    this.root.name = 'vr-hud';
    this.root.visible = false;
    this.camera.add(this.root);
    this.reticle = this.createSprite('+', [0, 0, -1], [0.035, 0.035, 1], {
      accent: '#ffffff',
      background: 'rgba(0,0,0,0)',
    });
    this.status = this.createSprite('VR', [0, -0.43, -1.2], [0.44, 0.11, 1]);
    this.recenter = this.createSprite('Centralizar', [-0.27, -0.3, -1], [0.24, 0.06, 1]);
    this.exit = this.createSprite('Sair', [0.27, -0.3, -1], [0.16, 0.06, 1]);
    this.buttons = new Map([
      ['recenter', this.recenter],
      ['exit', this.exit],
    ]);
    this.root.add(this.reticle, this.status, this.recenter, this.exit);
  }

  createSprite(text, position, scale, options) {
    const material = new SpriteMaterial({
      map: this.textureFactory(text, options),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new Sprite(material);
    sprite.position.fromArray(position);
    sprite.scale.fromArray(scale);
    sprite.renderOrder = 1000;
    sprite.userData.baseScale = sprite.scale.clone();
    return sprite;
  }

  setVisible(visible) {
    this.root.visible = Boolean(visible);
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
    for (const [key, sprite] of this.buttons) {
      sprite.scale.copy(sprite.userData.baseScale);
      if (key === id) sprite.scale.multiplyScalar(1.12);
    }
  }

  pick(raycaster) {
    const hits = raycaster.intersectObjects([...this.buttons.values()], false);
    if (!hits.length) return null;
    for (const [id, sprite] of this.buttons) if (sprite === hits[0].object) return id;
    return null;
  }

  trigger(id) {
    if (!this.buttons.has(id)) return;
    this.onAction(id);
  }

  dispose() {
    this.root.removeFromParent();
    const textures = new Set();
    this.root.traverse(object => {
      if (!object.material) return;
      if (object.material.map) textures.add(object.material.map);
      object.material.dispose();
    });
    for (const texture of textures) texture.dispose();
    this.buttons.clear();
  }
}
