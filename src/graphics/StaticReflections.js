import * as THREE from 'three';

/** Uma sonda estática por resolução, reaproveitada ao alternar a qualidade. */
export class StaticReflections {
  constructor(renderer, scene, config = null) {
    Object.assign(this, { renderer, scene, config });
    this.targets = new Map();
  }

  needsCapture(size) {
    return size > 0 && !this.targets.has(size);
  }

  prepare(size, capture = true) {
    if (capture && this.needsCapture(size)) {
      try {
        this.targets.set(size, this.capture(size));
      } catch (error) {
        this.targets.set(size, null);
        console.warn('Sonda de reflexos indisponível nesta resolução.', error);
      }
    }
    const target = size > 0 && (this.targets.get(size) || [...this.targets.values()].find(Boolean));
    this.scene.environment = target ? target.texture : null;
  }

  capture(size) {
    const { renderer, scene } = this;
    const previousTarget = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMip = renderer.getActiveMipmapLevel();
    const shadows = renderer.shadowMap.enabled;
    const xr = renderer.xr.enabled;
    const cube = new THREE.WebGLCubeRenderTarget(size);
    let generator;
    try {
      const camera = new THREE.CubeCamera(0.1, 65, cube);
      camera.position.set(4.5 * (this.config?.width / 20 ?? 1), 2.1, -7 * (this.config?.depth / 30 ?? 1));
      scene.environment = null;
      renderer.shadowMap.enabled = false;
      generator = new THREE.PMREMGenerator(renderer);
      camera.update(renderer, scene);
      return generator.fromCubemap(cube.texture);
    } finally {
      renderer.xr.enabled = xr;
      renderer.shadowMap.enabled = shadows;
      renderer.setRenderTarget(previousTarget, previousFace, previousMip);
      cube.dispose();
      generator?.dispose();
    }
  }

  dispose() {
    for (const target of this.targets.values()) {
      if (!target) continue;
      if (this.scene.environment === target.texture) this.scene.environment = null;
      target.dispose();
    }
    this.targets.clear();
  }
}
