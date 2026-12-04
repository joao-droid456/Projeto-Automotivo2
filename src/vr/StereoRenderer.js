import {
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import { getEyeOptics, normalizeViewerProfile } from './ViewerProfile.js';

export class StereoRenderer {
  constructor(renderer, { eyeSeparation = 0.064, profile = {} } = {}) {
    this.renderer = renderer;
    this.profile = normalizeViewerProfile({ ipd: eyeSeparation, ...profile });
    this.stereo = {
      cameraL: new PerspectiveCamera(),
      cameraR: new PerspectiveCamera(),
      eyeSep: this.profile.ipd,
    };
    this.eyesSwapped = false;
    this.size = new Vector2();
    this.bufferSize = new Vector2();
    this.viewport = new Vector4();
    this.scissor = new Vector4();
    this.headPosition = new Vector3();
    this.eyeOffset = new Vector3();
    const type = renderer.extensions?.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType;
    this.targets = [new WebGLRenderTarget(1, 1, { type }), new WebGLRenderTarget(1, 1, { type })];
    for (const target of this.targets) {
      target.texture.generateMipmaps = false;
      target.samples = Math.min(2, renderer.capabilities?.maxSamples || 0);
    }
    this.compositeScene = new Scene();
    this.compositeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.compositeMaterial = new ShaderMaterial({
      uniforms: {
        leftImage: { value: this.targets[0].texture },
        rightImage: { value: this.targets[1].texture },
        leftCenter: { value: new Vector2() },
        rightCenter: { value: new Vector2() },
        screenTan: { value: new Vector2() },
        leftBounds: { value: new Vector4() },
        rightBounds: { value: new Vector4() },
        distortion: { value: new Vector2() },
        aperture: { value: 1 },
        swapped: { value: false },
        calibration: { value: false },
      },
      vertexShader: `
        varying vec2 lensUV;
        void main() {
          lensUV = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 lensUV;
        uniform sampler2D leftImage, rightImage;
        uniform vec2 leftCenter, rightCenter, screenTan, distortion;
        uniform vec4 leftBounds, rightBounds;
        uniform float aperture;
        uniform bool swapped, calibration;
        void main() {
          bool left = lensUV.x < 0.5;
          vec2 uv = vec2(left ? lensUV.x * 2.0 : (lensUV.x - 0.5) * 2.0, lensUV.y);
          vec2 ray = (uv - (left ? leftCenter : rightCenter)) * screenTan;
          float r2 = dot(ray, ray);
          vec2 warped = ray * (1.0 + distortion.x * r2 + distortion.y * r2 * r2);
          bool sourceLeft = swapped ? !left : left;
          vec4 bounds = sourceLeft ? leftBounds : rightBounds;
          vec2 sourceUV = (warped + vec2(bounds.x, bounds.z)) /
            vec2(bounds.x + bounds.y, bounds.z + bounds.w);
          float edge = 1.0 - smoothstep(0.94, 1.0, length(ray) / aperture);
          vec2 inside = step(vec2(0.0), sourceUV) * step(sourceUV, vec2(1.0));
          float visible = edge * inside.x * inside.y;
          vec2 safeUV = clamp(sourceUV, vec2(0.001), vec2(0.999));
          if (calibration) {
            // Uma marca única por lente evita fundir acidentalmente linhas vizinhas da grade.
            float ring = 1.0 - smoothstep(0.002, 0.006, abs(length(warped) - 0.085));
            vec2 bar = left ? warped : warped.yx;
            float line = (1.0 - smoothstep(0.002, 0.005, abs(bar.x))) *
                         (1.0 - smoothstep(0.052, 0.057, abs(bar.y)));
            gl_FragColor = vec4(vec3(max(ring, line)), 1.0);
          } else {
            gl_FragColor = sourceLeft ? texture2D(leftImage, safeUV) : texture2D(rightImage, safeUV);
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * visible, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.composite = new Mesh(new PlaneGeometry(2, 2), this.compositeMaterial);
    this.composite.frustumCulled = false;
    this.compositeScene.add(this.composite);
    this.opticsKey = '';
  }

  configure(profile) {
    this.profile = normalizeViewerProfile({ ...this.profile, ...profile });
    this.stereo.eyeSep = this.profile.ipd;
    this.opticsKey = '';
  }
  setEyeSeparation(value) {
    if (Number.isFinite(value)) this.configure({ ipd: value });
  }
  setEyesSwapped(value) {
    this.eyesSwapped = Boolean(value);
  }
  setCalibration(value) {
    this.compositeMaterial.uniforms.calibration.value = Boolean(value);
  }

  updateEyes(camera, width, height) {
    camera.updateWorldMatrix(true, false);
    camera.getWorldPosition(this.headPosition);
    camera.getWorldQuaternion(this.stereo.cameraL.quaternion);
    this.stereo.cameraR.quaternion.copy(this.stereo.cameraL.quaternion);
    this.eyeOffset.set(this.profile.ipd / 2, 0, 0).applyQuaternion(this.stereo.cameraL.quaternion);
    this.stereo.cameraL.position.copy(this.headPosition).sub(this.eyeOffset);
    this.stereo.cameraR.position.copy(this.headPosition).add(this.eyeOffset);
    const key = `${width}:${height}:${camera.near}:${camera.far}`;
    if (key !== this.opticsKey) {
      this.opticsKey = key;
      const uniforms = this.compositeMaterial.uniforms;
      for (const [index, eye] of [this.stereo.cameraL, this.stereo.cameraR].entries()) {
        const optics = getEyeOptics(this.profile, width, height, index === 0 ? 'left' : 'right');
        const [left, right, bottom, top] = optics.tangents;
        eye.near = camera.near;
        eye.far = camera.far;
        eye.projectionMatrix.makePerspective(
          -left * eye.near,
          right * eye.near,
          top * eye.near,
          -bottom * eye.near,
          eye.near,
          eye.far,
        );
        eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
        uniforms[index === 0 ? 'leftCenter' : 'rightCenter'].value.fromArray(optics.center);
        uniforms[index === 0 ? 'leftBounds' : 'rightBounds'].value.fromArray(optics.tangents);
        uniforms.screenTan.value.fromArray(optics.screen);
        uniforms.aperture.value = optics.radius;
      }
      uniforms.distortion.value.set(this.profile.k1, this.profile.k2);
    }
    for (const eye of [this.stereo.cameraL, this.stereo.cameraR]) {
      eye.layers.mask = camera.layers.mask;
      eye.updateMatrixWorld(true);
    }
    this.compositeMaterial.uniforms.swapped.value = this.eyesSwapped;
  }

  render(scene, camera) {
    const renderer = this.renderer;
    renderer.getSize(this.size);
    const { x: width, y: height } = this.size;
    if (width <= 0 || height <= 0) return;
    scene.updateMatrixWorld();
    this.updateEyes(camera, width, height);
    if (renderer.getDrawingBufferSize) renderer.getDrawingBufferSize(this.bufferSize);
    else this.bufferSize.copy(this.size).multiplyScalar(renderer.getPixelRatio?.() || 1);
    const maxSize = Math.min(1536, renderer.capabilities?.maxTextureSize || 1536);
    const scale = Math.min(
      1,
      maxSize / Math.max(this.bufferSize.x / 2, this.bufferSize.y),
      Math.sqrt(1048576 / Math.max(1, (this.bufferSize.x / 2) * this.bufferSize.y)),
    );
    const eyeWidth = Math.max(1, Math.floor((this.bufferSize.x / 2) * scale));
    const eyeHeight = Math.max(1, Math.floor(this.bufferSize.y * scale));
    for (const target of this.targets) {
      if (target.width !== eyeWidth || target.height !== eyeHeight) target.setSize(eyeWidth, eyeHeight);
    }
    const previousTarget = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace?.() || 0;
    const previousMip = renderer.getActiveMipmapLevel?.() || 0;
    const autoClear = renderer.autoClear;
    const scissorTest = renderer.getScissorTest();
    const shadowMap = renderer.shadowMap;
    const updateShadows = shadowMap?.autoUpdate;
    const xrEnabled = renderer.xr?.enabled;
    renderer.getViewport(this.viewport);
    renderer.getScissor(this.scissor);
    try {
      if (renderer.xr) renderer.xr.enabled = false;
      renderer.autoClear = false;
      for (const [index, eye] of [this.stereo.cameraL, this.stereo.cameraR].entries()) {
        // Render targets usam pixels físicos; setViewport() multiplicaria o DPR outra vez.
        this.targets[index].viewport.set(0, 0, eyeWidth, eyeHeight);
        renderer.setRenderTarget(this.targets[index]);
        renderer.setScissorTest(false);
        renderer.clear();
        renderer.render(scene, eye);
        if (shadowMap?.enabled) shadowMap.autoUpdate = false;
      }
      renderer.setRenderTarget(previousTarget, previousFace, previousMip);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
      renderer.render(this.compositeScene, this.compositeCamera);
    } finally {
      renderer.setRenderTarget(previousTarget, previousFace, previousMip);
      renderer.setViewport(this.viewport.x, this.viewport.y, this.viewport.z, this.viewport.w);
      renderer.setScissor(this.scissor.x, this.scissor.y, this.scissor.z, this.scissor.w);
      renderer.setScissorTest(scissorTest);
      renderer.autoClear = autoClear;
      if (renderer.xr) renderer.xr.enabled = xrEnabled;
      if (shadowMap) shadowMap.autoUpdate = updateShadows;
    }
  }
  releaseTargets() {
    for (const target of this.targets) target.dispose();
  }
  dispose() {
    this.releaseTargets();
    this.composite.geometry.dispose();
    this.compositeMaterial.dispose();
  }
}
