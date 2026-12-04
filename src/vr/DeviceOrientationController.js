import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

const SENSOR_TO_WORLD = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);

export class DeviceOrientationController {
  constructor(camera, { target = globalThis, smoothing = 45 } = {}) {
    this.camera = camera;
    this.target = target;
    this.smoothing = smoothing;
    this.enabled = false;
    this.hasReading = false;
    this.snapNext = true;
    this.initialYaw = 0;
    this.generation = 0;
    this.euler = new Euler();
    this.targetQuaternion = new Quaternion();
    this.desiredQuaternion = new Quaternion();
    this.recenterQuaternion = new Quaternion();
    this.screenQuaternion = new Quaternion();
    this.sensorQuaternion = new Quaternion();
    this.upAxis = new Vector3(0, 0, 1);
    this.yawAxis = new Vector3(0, 1, 0);
    this.onOrientation = this.onOrientation.bind(this);
  }

  async enable() {
    if (this.enabled) return true;
    const generation = ++this.generation;
    const EventType = this.target.DeviceOrientationEvent;
    if (typeof EventType === 'undefined')
      throw new Error('Sensores de orientação indisponíveis neste navegador.');
    if (typeof EventType.requestPermission === 'function') {
      const permission = await EventType.requestPermission();
      if (permission !== 'granted') throw new Error('Permissão dos sensores de orientação negada.');
    }
    if (generation !== this.generation) return false;
    this.hasReading = false;
    this.snapNext = true;
    this.initialYaw = 0;
    this.recenterQuaternion.identity();
    this.target.addEventListener('deviceorientation', this.onOrientation, { passive: true });
    this.enabled = true;
    return true;
  }

  disable() {
    this.generation++;
    this.target.removeEventListener('deviceorientation', this.onOrientation);
    this.enabled = false;
    this.hasReading = false;
  }

  onOrientation(event) {
    if (!this.enabled) return;
    if (![event.alpha, event.beta, event.gamma].every(Number.isFinite)) return;
    const alpha = MathUtils.degToRad(event.alpha);
    const beta = MathUtils.degToRad(event.beta);
    const gamma = MathUtils.degToRad(event.gamma);
    const screenAngle = this.target.screen?.orientation?.angle ?? this.target.orientation ?? 0;
    this.euler.set(beta, alpha, -gamma, 'YXZ');
    this.sensorQuaternion.setFromEuler(this.euler).multiply(SENSOR_TO_WORLD);
    this.screenQuaternion.setFromAxisAngle(this.upAxis, -MathUtils.degToRad(screenAngle));
    this.targetQuaternion.copy(this.sensorQuaternion).multiply(this.screenQuaternion);
    if (!this.hasReading) {
      this.hasReading = true;
      this.recenter(this.initialYaw);
    }
  }

  update(dt) {
    if (!this.enabled || !this.hasReading || !Number.isFinite(dt) || dt < 0) return;
    this.desiredQuaternion.copy(this.recenterQuaternion).multiply(this.targetQuaternion);
    if (this.snapNext) {
      this.camera.quaternion.copy(this.desiredQuaternion);
      this.snapNext = false;
    } else {
      this.camera.quaternion.slerp(
        this.desiredQuaternion,
        1 - Math.exp(-this.smoothing * Math.min(dt, 0.05)),
      );
    }
  }

  recenter(yaw = 0) {
    if (!Number.isFinite(yaw)) return;
    this.initialYaw = yaw;
    if (!this.hasReading) return;
    this.euler.setFromQuaternion(this.targetQuaternion, 'YXZ');
    this.recenterQuaternion.setFromAxisAngle(this.yawAxis, yaw - this.euler.y);
    this.snapNext = true;
  }
}
