import { StereoCamera, Vector2, Vector4 } from 'three';

export class StereoRenderer {
  constructor(renderer, { eyeSeparation = 0.064 } = {}) {
    this.renderer = renderer;
    this.stereo = new StereoCamera();
    this.stereo.aspect = 0.5;
    this.stereo.eyeSep = eyeSeparation;
    this.size = new Vector2();
    this.viewport = new Vector4();
    this.scissor = new Vector4();
  }

  setEyeSeparation(value) {
    if (!Number.isFinite(value) || value <= 0) return;
    this.stereo.eyeSep = value;
  }

  render(scene, camera) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld(true);
    this.stereo.update(camera);
    this.renderer.getSize(this.size);
    const width = this.size.x;
    const height = this.size.y;
    const halfWidth = width / 2;
    const autoClear = this.renderer.autoClear;
    const scissorTest = this.renderer.getScissorTest();
    const shadowMap = this.renderer.shadowMap;
    const updateShadows = shadowMap?.autoUpdate;
    this.renderer.getViewport(this.viewport);
    this.renderer.getScissor(this.scissor);
    try {
      this.renderer.autoClear = false;
      this.renderer.clear();
      this.renderer.setScissorTest(true);
      this.renderer.setScissor(0, 0, halfWidth, height);
      this.renderer.setViewport(0, 0, halfWidth, height);
      this.renderer.render(scene, this.stereo.cameraL);
      // As duas câmeras usam os mesmos mapas de sombra da cena.
      if (shadowMap?.enabled) shadowMap.autoUpdate = false;
      this.renderer.setScissor(halfWidth, 0, halfWidth, height);
      this.renderer.setViewport(halfWidth, 0, halfWidth, height);
      this.renderer.render(scene, this.stereo.cameraR);
    } finally {
      this.renderer.setViewport(this.viewport.x, this.viewport.y, this.viewport.z, this.viewport.w);
      this.renderer.setScissor(this.scissor.x, this.scissor.y, this.scissor.z, this.scissor.w);
      this.renderer.setScissorTest(scissorTest);
      this.renderer.autoClear = autoClear;
      if (shadowMap?.enabled) shadowMap.autoUpdate = updateShadows;
    }
  }
}
