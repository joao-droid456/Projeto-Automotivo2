import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  StereoCamera,
  Vector2,
  Vector4,
} from 'three';

export class StereoRenderer {
  constructor(renderer, { eyeSeparation = 0.064 } = {}) {
    this.renderer = renderer;
    this.stereo = new StereoCamera();
    this.stereo.aspect = 0.5;
    this.stereo.eyeSep = eyeSeparation;
    this.eyesSwapped = false;
    this.size = new Vector2();
    this.viewport = new Vector4();
    this.scissor = new Vector4();
    // A máscara faz parte do canvas: também aparece ao compartilhar/capturar o VR.
    this.maskScene = new Scene();
    this.maskCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.maskMaterial = new ShaderMaterial({
      uniforms: { eyeAspect: { value: 1 } },
      vertexShader: `
        varying vec2 lensUV;
        void main() {
          lensUV = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 lensUV;
        uniform float eyeAspect;
        void main() {
          // Duas aberturas circulares, centradas em cada olho, em pixels da tela.
          vec2 eyeUV = vec2(fract(lensUV.x * 2.0), lensUV.y) - 0.5;
          eyeUV.x *= eyeAspect;
          float radius = length(eyeUV) / (0.47 * min(eyeAspect, 1.0));
          float edge = smoothstep(0.88, 1.0, radius);
          gl_FragColor = vec4(0.0, 0.0, 0.0, edge);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.mask = new Mesh(new PlaneGeometry(2, 2), this.maskMaterial);
    this.mask.name = 'cardboard-lens-mask';
    this.mask.frustumCulled = false;
    this.maskScene.add(this.mask);
  }

  setEyeSeparation(value) {
    if (!Number.isFinite(value) || value <= 0) return;
    this.stereo.eyeSep = value;
  }

  setEyesSwapped(value) {
    this.eyesSwapped = Boolean(value);
  }

  render(scene, camera) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld(true);
    this.stereo.update(camera);
    // Atualiza os dois olhos a partir da mesma pose antes de desenhar qualquer um.
    this.stereo.cameraL.updateMatrixWorld(true);
    this.stereo.cameraR.updateMatrixWorld(true);
    const left = this.eyesSwapped ? this.stereo.cameraR : this.stereo.cameraL;
    const right = this.eyesSwapped ? this.stereo.cameraL : this.stereo.cameraR;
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
      this.renderer.setScissorTest(false);
      this.renderer.clear();
      this.renderer.setScissorTest(true);
      this.renderer.setScissor(0, 0, halfWidth, height);
      this.renderer.setViewport(0, 0, halfWidth, height);
      this.renderer.render(scene, left);
      // As duas câmeras usam os mesmos mapas de sombra da cena.
      if (shadowMap?.enabled) shadowMap.autoUpdate = false;
      this.renderer.setScissor(halfWidth, 0, halfWidth, height);
      this.renderer.setViewport(halfWidth, 0, halfWidth, height);
      this.renderer.render(scene, right);
      this.maskMaterial.uniforms.eyeAspect.value = halfWidth / Math.max(height, 1);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, width, height);
      this.renderer.render(this.maskScene, this.maskCamera);
    } finally {
      this.renderer.setViewport(this.viewport.x, this.viewport.y, this.viewport.z, this.viewport.w);
      this.renderer.setScissor(this.scissor.x, this.scissor.y, this.scissor.z, this.scissor.w);
      this.renderer.setScissorTest(scissorTest);
      this.renderer.autoClear = autoClear;
      if (shadowMap?.enabled) shadowMap.autoUpdate = updateShadows;
    }
  }

  dispose() {
    this.mask.geometry.dispose();
    this.maskMaterial.dispose();
  }
}
