import { Euler, Group, MathUtils, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { detectVRSupport } from './Compatibility.js';
import { DeviceOrientationController } from './DeviceOrientationController.js';
import { StereoRenderer } from './StereoRenderer.js';
import { VRHUD } from './VRHUD.js';
import { VRInput } from './VRInput.js';
import { loadViewerProfile, saveViewerProfile } from './ViewerProfile.js';

const immersivePixelRatioLimit = 1.25;
const phoneSharingPixelRatioLimit = 1;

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
    this.savedLocalPosition = new Vector3();
    this.savedLocalQuaternion = new Quaternion();
    this.savedScale = new Vector3();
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
    let storage;
    try {
      storage = target.localStorage;
    } catch {
      /* Armazenamento pode estar bloqueado. */
    }
    this.storage = storage;
    const profile = loadViewerProfile(storage, null);
    this.hasViewerProfile = Boolean(profile);
    this.stereo = new StereoRenderer(this.renderer, { profile: profile || {} });
    this.menuNeedsAnchor = false;
    this.lastTrackingMessage = null;
    this.entryToken = 0;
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
    const entryToken = ++this.entryToken;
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
      this.savedLocalPosition.copy(this.camera.position);
      this.savedLocalQuaternion.copy(this.camera.quaternion);
      this.savedScale.copy(this.camera.scale);
      this.previousPixelRatio = this.renderer.getPixelRatio?.() ?? 1;
      this.scene.add(this.rig);
      this.rig.position.set(
        this.savedPosition.x,
        this.savedPosition.y - this.engine.config.eyeHeight,
        this.savedPosition.z,
      );
      this.recenterEuler.setFromQuaternion(this.savedQuaternion, 'YXZ');
      this.rig.rotation.set(0, this.recenterEuler.y, 0);
      this.rig.add(this.camera);
      this.camera.position.set(0, this.engine.config.eyeHeight, 0);
      this.camera.quaternion.identity();
      this.camera.scale.setScalar(1);
      this.camera.updateMatrixWorld(true);
      this.entered = true;
      if (selected === 'webxr') await this.startWebXR();
      else {
        const permission = this.orientation.enable();
        this.requestImmersiveBrowserState();
        await permission;
      }
      if (entryToken !== this.entryToken || !this.entered) return false;
      this.mode = selected;
      this.active = true;
      this.applyImmersivePixelRatio();
      this.input.setActive(true);
      this.hud.setVisible(selected !== 'phone');
      this.hud.anchor(this.scene);
      this.focusedHUD = null;
      if (selected !== 'phone') {
        this.setStatus('Oficina · VR');
      }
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
    if (!this.entered) {
      await session.end();
      return;
    }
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
    const lock = () => {
      try {
        this.target.screen?.orientation
          ?.lock?.('landscape')
          ?.then?.(() => {
            if (this.entered) this.ownsOrientationLock = true;
            else this.target.screen?.orientation?.unlock?.();
          })
          ?.catch?.(() => {});
      } catch {
        /* Safari pode não oferecer bloqueio de orientação. */
      }
    };
    try {
      const document = this.target.document;
      if (!document?.fullscreenElement && document?.documentElement?.requestFullscreen) {
        document.documentElement
          .requestFullscreen()
          ?.then?.(() => {
            this.ownsFullscreen = true;
            if (!this.entered) {
              document.exitFullscreen?.()?.catch?.(() => {});
              this.ownsFullscreen = false;
            } else lock();
          })
          ?.catch?.(() => {});
      } else lock();
    } catch {
      this.onError('O navegador não permitiu ativar tela cheia.');
    }
  }

  onSessionEnd() {
    this.session = null;
    this.restore();
  }

  async exit() {
    if (!this.active && !this.session && !this.entered) return;
    this.entryToken++;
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
    this.hud.root.removeFromParent();
    for (const controller of this.controllers) controller.removeFromParent();
    this.controllers.length = 0;
    if (this.session) {
      this.session.removeEventListener?.('end', this.onSessionEnd);
      this.session = null;
    }
    this.renderer.xr.enabled = false;
    this.renderer.xr.setFramebufferScaleFactor?.(1);
    if (this.savedParent) this.savedParent.add(this.camera);
    else this.camera.removeFromParent();
    this.camera.position.copy(this.savedLocalPosition);
    this.camera.quaternion.copy(this.savedLocalQuaternion);
    this.camera.scale.copy(this.savedScale);
    this.camera.updateMatrixWorld(true);
    this.rig.removeFromParent();
    this.renderer.setPixelRatio?.(this.previousPixelRatio);
    this.recenterYaw = null;
    this.active = false;
    this.mode = null;
    this.phoneSharing = false;
    this.stereo.releaseTargets();
    this.stereo.setCalibration(false);
    try {
      if (this.ownsOrientationLock) this.target.screen?.orientation?.unlock?.();
      this.ownsOrientationLock = false;
    } catch {
      /* API opcional. */
    }
    if (this.ownsFullscreen) {
      this.target.document?.exitFullscreen?.()?.catch?.(() => {});
      this.ownsFullscreen = false;
    }
    this.engine.onVRTrackingStatus?.('');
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
    if (this.menuNeedsAnchor) {
      this.hud.anchor(this.scene);
      this.menuNeedsAnchor = false;
    }
    const portrait =
      (this.renderer.domElement?.clientHeight || 0) > (this.renderer.domElement?.clientWidth || 0);
    const message =
      !this.orientation.hasReading && this.mode !== 'webxr'
        ? 'Aguardando sensores. Mova o celular e permita o acesso a movimento.'
        : this.mode === 'cardboard' && portrait
          ? 'Gire o celular para a horizontal.'
          : '';
    if (message !== this.lastTrackingMessage) {
      this.lastTrackingMessage = message;
      this.engine.onVRTrackingStatus?.(message);
    }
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

  recenter(yaw = ['phone', 'cardboard'].includes(this.mode) && this.engine.driving?.active ? Math.PI : 0) {
    if (!this.active) return;
    if (this.mode === 'phone' || this.mode === 'cardboard') {
      this.orientation.recenter(yaw);
      this.menuNeedsAnchor = true;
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
    if (enabled) this.hud.anchor(this.scene);
    else {
      this.stereo.releaseTargets();
      this.stereo.setCalibration(false);
    }
    if (enabled) this.setStatus('Oficina · VR');
    this.applyImmersivePixelRatio();
    return true;
  }

  setPhoneSharing(sharing) {
    if (this.mode !== 'phone') return;
    this.phoneSharing = sharing;
    this.applyImmersivePixelRatio();
  }

  configureViewer(profile) {
    this.stereo.configure(profile);
    this.hasViewerProfile = true;
    saveViewerProfile(this.storage, this.stereo.profile);
  }

  setBasePixelRatio(ratio) {
    this.previousPixelRatio = ratio;
    if (this.active) this.applyImmersivePixelRatio();
  }

  applyImmersivePixelRatio() {
    // O WebXR dimensiona seu próprio framebuffer e não aceita redimensionar o canvas em sessão.
    if (this.mode === 'webxr') return;
    const limit = this.phoneSharing ? phoneSharingPixelRatioLimit : immersivePixelRatioLimit;
    const canvas = this.renderer.domElement;
    const captureLimit = this.phoneSharing
      ? Math.min(1, 1280 / Math.max(canvas?.clientWidth || 1, canvas?.clientHeight || 1))
      : limit;
    this.renderer.setPixelRatio?.(Math.min(this.previousPixelRatio, limit, captureLimit));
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
