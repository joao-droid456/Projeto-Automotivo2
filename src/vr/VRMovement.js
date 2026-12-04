import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

export class VRMovement {
  constructor(engine) {
    this.engine = engine;
    this.velocity = new Vector3();
    this.direction = new Vector3();
    this.upAxis = new Vector3(0, 1, 0);
    this.euler = new Euler();
    this.quaternion = new Quaternion();
  }

  update(dt) {
    const { vr, collision, config } = this.engine;
    if (!vr.active || this.engine.driving?.active) return this.reset();
    if (!vr.input.hasExternalInput()) return this.reset();
    const move = vr.input.move;
    if (!move.x && !move.y) return this.reset();
    this.direction.set(move.x, 0, move.y);
    if (this.direction.lengthSq() > 1) this.direction.normalize();
    vr.camera.getWorldQuaternion(this.quaternion);
    this.euler.setFromQuaternion(this.quaternion, 'YXZ');
    this.direction.applyAxisAngle(this.upAxis, this.euler.y);
    const speed =
      vr.mode === 'cardboard'
        ? Math.min(config.walkSpeed, 1.5)
        : vr.input.keys.has('ShiftLeft') || vr.input.keys.has('ShiftRight')
          ? config.runSpeed
          : config.walkSpeed;
    this.direction.multiplyScalar(speed);
    this.velocity.lerp(this.direction, 1 - Math.exp(-14 * MathUtils.clamp(dt, 0, 0.05)));
    collision.move(vr.rig.position, this.velocity.x * dt, this.velocity.z * dt);
    return this.velocity;
  }

  reset() {
    this.velocity.set(0, 0, 0);
    return this.velocity;
  }
}
