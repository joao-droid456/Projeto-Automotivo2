import { Euler, Group, MathUtils, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { detectVRSupport } from './Compatibility.js';
import { DeviceOrientationController } from './DeviceOrientationController.js';
import { StereoRenderer } from './StereoRenderer.js';
import { VRHUD } from './VRHUD.js';
import { VRInput } from './VRInput.js';

const immersivePixelRatioLimit = 1.25;
const phoneSharingPixelRatioLimit = 1.5;

export class VRManager {
  constructor(
    engine,
    {
      target = globalThis,
      support = null,
      textureFactory,
      onInteract = () => {},
      onExit = () => {},
      onError = () => {},
    } = {},
  ) {
    this.engine = engine;
    this.target = target;
    this.scene = engine.scene;
    this.camera = engine.camera;
    this.renderer = engine.renderer;
    this.support = support;
    this.onInteract = onInteract;
    this.onExit = onExit;
    this.onError = onError;
    this.active = false;
    this.entered = false;
    this.entering = false;
    this.mode = null;
    this.session = null;
    this.rig = new Group();
    this.rig.name = 'vr-player-rig';
    this.savedPosition = new Vector3();
    this.savedQuaternion = new Quaternion();
    this.savedParent = null;
    this.previousPixelRatio = 1;
    this.phoneSharing = false;
    this.recenterYaw = null;
    this.recenterEuler = new Euler();
    this.worldQuaternion = new Quaternion();
    this.raycaster = new Raycaster();
    this.pointer = new Vector2();
    this.focusedHUD = null;
    this.controllers = [];
    this.orientation = new DeviceOrientationController(this.camera, { target });
    this.stereo = new StereoRenderer(this.renderer);
    this.hud = new VRHUD(this.camera, {
      textureFactory,
      onAction: id => {
        if (id === 'recenter') this.recenter();
        else if (id === 'exit') this.exit();
      },
    });
    this.input = new VRInput({
      target,
      canvas: this.renderer.domElement,
      onInteract: () => this.interact(),
      onRecenter: () => this.recenter(),
      onExit: () => this.exit(),
      onTap: () => this.interact(),
    });
    this.onSessionEnd = this.onSessionEnd.bind(this);
  }

  async detect() {
    if (!this.support) this.support = await detectVRSupport(this.target);
    return this.support;
  }

  async enter(mode = null) {
    if (this.active || this.entered || this.entering) return false;
    this.entering = true;
    try {
      const support = this.support || (await this.detect());
      const selected = mode || support.recommended;
      if (!selected) throw new Error('VR não está disponível neste dispositivo ou navegador.');
      if (selected === 'webxr' && !support.canUseWebXR)
        throw new Error('WebXR não está disponível neste navegador.');
      if (selected === 'phone' && !support.canUsePhone) {
        throw new Error('O modo celular precisa de sensores de orientação e um dispositivo de toque.');
      }
      if (selected === 'cardboard' && !support.canUseCardboard) {
        throw new Error('Os sensores de orientação não estão disponíveis neste dispositivo.');
      }
      this.camera.updateMatrixWorld(true);
      this.camera.getWorldPosition(this.savedPosition);
      this.camera.getWorldQuaternion(this.savedQuaternion);
      this.savedParent = this.camera.parent;
      this.previousPixelRatio = this.renderer.getPixelRatio?.() ?? 1;
      this.scene.add(this.rig);
      this.rig.position.set(this.savedPosition.x, 0, this.savedPosition.z);
      this.rig.rotation.set(0, 0, 0);
      this.rig.add(this.camera);
      this.camera.position.set(0, this.engine.config.eyeHeight, 0);
      this.camera.quaternion.identity();
      this.camera.updateMatrixWorld(true);
      this.entered = true;
      if (selected === 'webxr') await this.startWebXR();
      else await this.orientation.enable();
      this.mode = selected;
      this.active = true;
      this.applyImmersivePixelRatio();
      this.input.setActive(true);
      this.hud.setVisible(selected !== 'phone');
      this.focusedHUD = null;
      if (selected !== 'phone') {
        this.setStatus(
          selected === 'webxr' ? 'WebXR · 6DoF quando disponível' : 'Cardboard · orientação 3DoF',
        );
      }
      this.requestImmersiveBrowserState();
      return true;
    } catch (error) {
      this.restore();
      throw error;
    } finally {
      this.entering = false;
    }
  }

  async startWebXR() {
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.xr.setFramebufferScaleFactor?.(0.85);
    const session = await this.target.navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor'],
    });
    this.session = session;
    session.addEventListener('end', this.onSessionEnd);
    await this.renderer.xr.setSession(session);
    for (let index = 0; index < 2; index++) {
      const controller = this.renderer.xr.getController?.(index);
      if (!controller) continue;
      controller.addEventListener('selectstart', () => this.interact());
      this.rig.add(controller);
      this.controllers.push(controller);
    }
  }

  requestImmersiveBrowserState() {
    try {
      this.target.screen?.orientation?.lock?.('landscape')?.catch?.(() => {});
    } catch {
      this.onError('O navegador não permitiu bloquear a orientação horizontal.');
    }
    try {
      this.target.document?.documentElement?.requestFullscreen?.()?.catch?.(() => {});
    } catch {
      this.onError('O navegador não permitiu ativar tela cheia.');
    }
  }

  onSessionEnd() {
    this.session = null;
    this.restore();
  }

  async exit() {
    if (!this.active && !this.session) return;
    const session = this.session;
    this.session = null;
    if (session) {
      try {
        await session.end();
      } catch {
        this.onError('Não foi possível encerrar a sessão WebXR normalmente.');
      }
    }
    this.restore();
  }

  restore() {
    if (!this.entered) return;
    const wasActive = this.active;
    this.entered = false;
    this.input.setActive(false);
    this.orientation.disable();
    this.hud.setVisible(false);
    for (const controller of this.controllers) controller.removeFromParent();
    this.controllers.length = 0;
    if (this.session) {
      this.session.removeEventListener?.('end', this.onSessionEnd);
      this.session = null;
    }
    this.renderer.xr.enabled = false;
    this.renderer.xr.setFramebufferScaleFactor?.(1);
    if (this.savedParent) this.savedParent.attach(this.camera);
    else this.camera.removeFromParent();
    this.camera.position.copy(this.savedPosition);
    this.camera.quaternion.copy(this.savedQuaternion);
    this.camera.updateMatrixWorld(true);
    this.rig.removeFromParent();
    this.renderer.setPixelRatio?.(this.previousPixelRatio);
    this.recenterYaw = null;
    this.active = false;
    this.mode = null;
    this.phoneSharing = false;
    if (wasActive) this.onExit();
  }

  update(dt) {
    if (!this.active) return;
    if (this.mode === 'phone' || this.mode === 'cardboard') this.orientation.update(dt);
    this.input.update();
    if (this.recenterYaw !== null) {
      this.rig.rotation.y = MathUtils.damp(this.rig.rotation.y, this.recenterYaw, 12, dt);
      if (Math.abs(this.rig.rotation.y - this.recenterYaw) < 0.001) {
        this.rig.rotation.y = this.recenterYaw;
        this.recenterYaw = null;
      }
    }
    this.camera.updateMatrixWorld(true);
    if (this.mode === 'phone') return;
    this.raycaster.setFromCamera(this.pointer.set(0, 0), this.camera);
    this.focusedHUD = this.hud.pick(this.raycaster);
    this.hud.setFocused(this.focusedHUD);
  }

  interact() {
    if (!this.active) return;
    if (this.focusedHUD) this.hud.trigger(this.focusedHUD);
    else this.onInteract();
  }

  recenter(yaw = this.mode === 'phone' && this.engine.driving?.active ? Math.PI : 0) {
    if (!this.active) return;
    if (this.mode === 'phone' || this.mode === 'cardboard') {
      this.orientation.recenter(yaw);
      return;
    }
    this.camera.getWorldQuaternion(this.worldQuaternion);
    this.recenterEuler.setFromQuaternion(this.worldQuaternion, 'YXZ');
    this.recenterYaw = this.rig.rotation.y - this.recenterEuler.y;
  }

  setStatus(text) {
    this.hud.setStatus(text);
  }

  setPhoneVR(enabled) {
    if (!this.active || !['phone', 'cardboard'].includes(this.mode)) return false;
    if (enabled && !this.support.canUseCardboard) return false;
    if (!enabled && !this.support.canUsePhone) return false;
    this.mode = enabled ? 'cardboard' : 'phone';
    this.phoneSharing = false;
    this.focusedHUD = null;
    this.hud.setFocused(null);
    this.hud.setVisible(enabled);
    if (enabled) this.setStatus('VR · Tela dividida');
    this.applyImmersivePixelRatio();
    return true;
  }

  setPhoneSharing(sharing) {
    if (this.mode !== 'phone') return;
    this.phoneSharing = sharing;
    this.applyImmersivePixelRatio();
  }

  setBasePixelRatio(ratio) {
    this.previousPixelRatio = ratio;
    if (this.active) this.applyImmersivePixelRatio();
  }

  applyImmersivePixelRatio() {
    // O WebXR dimensiona seu próprio framebuffer e não aceita redimensionar o canvas em sessão.
    if (this.mode === 'webxr') return;
    const limit = this.phoneSharing ? phoneSharingPixelRatioLimit : immersivePixelRatioLimit;
    this.renderer.setPixelRatio?.(Math.min(this.previousPixelRatio, limit));
  }

  render(scene, camera) {
    if (this.active && this.mode === 'cardboard') this.stereo.render(scene, camera);
    else this.renderer.render(scene, camera);
  }

  dispose() {
    this.exit();
    this.input.dispose();
    this.hud.dispose();
    this.stereo.dispose();
  }
}
