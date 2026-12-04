import * as THREE from 'three';
import { VehicleMotion } from '../machines/VehicleMotion.js';
import { DrivableCar } from '../objects/DrivableCar.js';
import { SkidMarks } from '../objects/SkidMarks.js';
import { DriftSmoke } from '../objects/DriftSmoke.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// Cápsula de três discos alinhada ao rumo: cobre 4,5 m × 1,9 m sem sobra no centro.
const CAR_HALF_WIDTH = 0.95;
const CAR_SAMPLES = [-1.3, 0, 1.3];
const CAR_BOX = CAR_HALF_WIDTH * 2;
const CRASH_MIN_KMH = 25;
const TIRE_PUNCTURE_KMH = 70;
const LIMP_DAMAGE = 0.62;
const LIMP_KMH = 55;

export class DrivingSystem {
  constructor(engine) {
    this.engine = engine;
    const { spawn, heading } = engine.outdoor.layout;
    this.car = new DrivableCar();
    engine.scene.add(this.car.group);
    this.motion = new VehicleMotion({ position: spawn, heading });
    this.baseMaxSpeed = this.motion.maxSpeed;
    this.active = false;
    this.nearby = false;
    this.touchHandbrake = false;
    this.marks = new SkidMarks(engine.scene);
    this.smoke = new DriftSmoke(engine.scene);
    this.smokeDensity = 1;
    this.smokeTimer = 0;
    this.playerPosition = new THREE.Vector3();
    this.cameraTarget = new THREE.Vector3();
    this.chasePosition = new THREE.Vector3();
    this.lookTarget = new THREE.Vector3();
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.lastMark = [null, null];
    this.damage = 0;
    this.crashCooldown = 0;
    this.shake = 0;
    this.onCrash = null;
    this.onRepair = null;
    this.onTireKnock = null;
    this.colliders = CAR_SAMPLES.map(() => engine.collision.addBox(spawn[0], spawn[1], CAR_BOX, CAR_BOX, 'carro-dirigivel'));
    this.applyPose();
    this.updateCollider();
  }

  get needsRepair() {
    return Boolean(this.flatWheelId) || this.damage > 0.02 || this.car.needsRepair;
  }

  get flatWheelLabel() {
    const id = this.flatWheelId;
    if (!id) return null;
    return `Pneu ${id.startsWith('front') ? 'dianteiro' : 'traseiro'} ${id.endsWith('left') ? 'esquerdo' : 'direito'}`;
  }

  repairStatus() {
    if (!this.needsRepair) return null;
    return {
      active: this.active,
      nearby: this.active || this.isNearby(),
      dents: this.car.dentCount(),
      flatWheelLabel: this.flatWheelLabel,
      parts: this.car.components.map(({ kind, label, state, bolts }) => ({ kind, label, state, bolts })),
    };
  }

  applyPose() {
    this.car.group.position.set(this.motion.x, 0, this.motion.z);
    this.car.group.rotation.set(0, this.motion.heading, 0);
  }

  updateCollider() {
    const sin = Math.sin(this.motion.heading), cos = Math.cos(this.motion.heading);
    CAR_SAMPLES.forEach((offset, index) => {
      const box = this.colliders[index];
      const x = this.motion.x + sin * offset, z = this.motion.z + cos * offset;
      box.minX = x - CAR_BOX / 2; box.maxX = x + CAR_BOX / 2;
      box.minZ = z - CAR_BOX / 2; box.maxZ = z + CAR_BOX / 2;
    });
  }

  setCollidersEnabled(enabled) {
    for (const box of this.colliders) box.enabled = enabled;
  }

  carBlocked(x, z, heading = this.motion.heading) {
    const sin = Math.sin(heading), cos = Math.cos(heading);
    return CAR_SAMPLES.some(offset =>
      this.engine.collision.blocked(x + sin * offset, z + cos * offset, CAR_HALF_WIDTH));
  }

  moveCar(x, z, heading, dx, dz, turn) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (CAR_HALF_WIDTH * 0.45)));
    const stepX = dx / steps, stepZ = dz / steps;
    let blockedX = false, blockedZ = false;
    for (let i = 0; i < steps; i++) {
      const beforeX = x, beforeZ = z;
      if (stepX !== 0) {
        if (!this.carBlocked(x + stepX, z, heading)) x += stepX;
        else blockedX = true;
      }
      if (stepZ !== 0) {
        if (!this.carBlocked(x, z + stepZ, heading)) z += stepZ;
        else blockedZ = true;
      }
      if (!turn) continue;
      // Apenas o avanço ou a ré efetivos sustentam a curva; deslizar de lado não faz o carro pivotar.
      const sin = Math.sin(heading), cos = Math.cos(heading);
      const expected = stepX * sin + stepZ * cos;
      if (Math.abs(expected) < 1e-6) continue;
      const travelled = (x - beforeX) * sin + (z - beforeZ) * cos;
      const next = heading + (turn / steps) * clamp(travelled / expected, 0, 1);
      if (next !== heading && !this.carBlocked(x, z, next)) heading = next;
    }
    return { x, z, heading, blockedX, blockedZ };
  }

  isNearby() {
    this.engine.camera.getWorldPosition(this.playerPosition);
    return Math.hypot(this.playerPosition.x - this.motion.x, this.playerPosition.z - this.motion.z) < 4.4;
  }

  tireStackAt(x, z) {
    const stacks = this.engine.outdoor?.stacks;
    if (!stacks) return null;
    const sin = Math.sin(this.motion.heading), cos = Math.cos(this.motion.heading);
    for (const stack of stacks) {
      if (!stack.collider.enabled) continue;
      const box = stack.collider;
      for (const offset of CAR_SAMPLES) {
        const px = x + sin * offset, pz = z + cos * offset;
        const dx = px - clamp(px, box.minX, box.maxX), dz = pz - clamp(pz, box.minZ, box.maxZ);
        if (dx * dx + dz * dz <= CAR_HALF_WIDTH * CAR_HALF_WIDTH) return stack;
      }
    }
    return null;
  }

  readInput() {
    const controls = this.engine.controls;
    const vrInput = this.engine.vr?.active ? this.engine.vr.input : null;
    const keys = vrInput?.keys ?? controls.keys;
    const has = (...codes) => codes.some(code => keys.has(code));
    const keySteer = Number(has('KeyD', 'ArrowRight')) - Number(has('KeyA', 'ArrowLeft'));
    const keyboardSteering = keySteer !== 0;
    const handbrake = has('Space') || this.touchHandbrake;
    if (vrInput) {
      return {
        throttle: -vrInput.move.y,
        steer: vrInput.move.x,
        keyboardSteering,
        handbrake,
      };
    }
    const { stick } = controls;
    return {
      throttle: clamp(Number(has('KeyW', 'ArrowUp')) - Number(has('KeyS', 'ArrowDown')) - stick.y, -1, 1),
      steer: clamp(keySteer + stick.x, -1, 1),
      keyboardSteering,
      handbrake,
    };
  }

  update(dt) {
    if (this.crashCooldown > 0) this.crashCooldown -= dt;
    this.shake *= Math.exp(-7 * dt);
    if (!this.active) {
      this.nearby = this.isNearby();
      this.smoke.update(dt, this.engine.camera);
      return;
    }
    if (this.flatWheelId) {
      this.car.update(dt);
      this.smoke.update(dt, this.engine.camera);
      this.updateCamera(dt);
      return;
    }
    const input = this.readInput();
    const previousX = this.motion.x, previousZ = this.motion.z, previousHeading = this.motion.heading;
    if (!this.motion.step(dt, input)) return;
    const movedX = this.motion.x - previousX, movedZ = this.motion.z - previousZ;
    const turn = this.motion.heading - previousHeading;
    let movement = this.moveCar(previousX, previousZ, previousHeading, movedX, movedZ, turn);
    if (movement.blockedX || movement.blockedZ) {
      // Pilhas de pneus cedem ao impacto: os pneus voam e o carro segue sem amassar.
      const stack = this.tireStackAt(previousX + movedX, previousZ + movedZ);
      if (stack) {
        stack.knock(movedX, movedZ, this.motion.speed);
        this.onTireKnock?.(this.motion.speed);
        movement = this.moveCar(previousX, previousZ, previousHeading, movedX, movedZ, turn);
      }
    }
    const { x, z, heading, blockedX, blockedZ } = movement;
    const impactX = blockedX ? this.motion.vx : 0;
    const impactZ = blockedZ ? this.motion.vz : 0;
    this.motion.x = x;
    this.motion.z = z;
    this.motion.heading = heading;
    this.motion.vx -= impactX;
    this.motion.vz -= impactZ;
    if (blockedX || blockedZ || heading !== previousHeading + turn) this.motion.syncAxes();
    this.applyPose();
    const impactSpeed = Math.hypot(impactX, impactZ);
    if (this.crashCooldown <= 0 && impactSpeed * 3.6 >= CRASH_MIN_KMH) {
      this.crash(impactSpeed, impactX / impactSpeed, impactZ / impactSpeed);
    }
    this.updateCollider();
    this.car.update(dt, {
      speed: this.motion.longitudinalSpeed,
      steer: this.motion.steer,
      turnAcceleration: (previousHeading - heading) * this.motion.longitudinalSpeed / Math.min(dt, 0.05),
      brake: input.throttle < 0 && this.motion.longitudinalSpeed > 0.4,
    });
    this.updateMarks(input);
    this.updateSmoke(dt, input);
    this.updateCamera(dt);
  }

  setSmokeDensity(density) {
    this.smokeDensity = density;
    this.smokeTimer = 0;
    if (!density) this.smoke.clear();
  }

  updateSmoke(dt, input) {
    if (!this.smokeDensity) return;
    this.smoke.update(dt, this.engine.camera);
    const slipping =
      this.motion.drifting || (input.handbrake && Math.abs(this.motion.longitudinalSpeed) > 4);
    if (!slipping) {
      this.smokeTimer = 0;
      return;
    }
    this.smokeTimer -= dt;
    if (this.smokeTimer > 0) return;
    const slip = Math.min(1, Math.abs(this.motion.lateralSpeed) / 5 + (input.handbrake ? 0.4 : 0));
    this.smokeTimer = (0.055 - slip * 0.025) / this.smokeDensity;
    const sin = Math.sin(this.motion.heading), cos = Math.cos(this.motion.heading);
    for (const side of [-1, 1]) {
      const wx = this.motion.x + side * 0.84 * cos - 1.21 * sin;
      const wz = this.motion.z - side * 0.84 * sin - 1.21 * cos;
      this.smoke.emit(wx, wz, 0.55 + slip * 0.7, this.motion.vx, this.motion.vz);
    }
  }

  updateMarks(input) {
    const slipping = this.motion.drifting || (input.handbrake && Math.abs(this.motion.longitudinalSpeed) > 4);
    if (!slipping) {
      this.lastMark[0] = this.lastMark[1] = null;
      return;
    }
    const sin = Math.sin(this.motion.heading), cos = Math.cos(this.motion.heading);
    for (const [index, side] of [[0, -1], [1, 1]]) {
      const wx = this.motion.x + side * 0.84 * cos - 1.21 * sin;
      const wz = this.motion.z - side * 0.84 * sin - 1.21 * cos;
      const last = this.lastMark[index];
      if (!last || Math.hypot(wx - last.x, wz - last.z) > 0.34) {
        this.marks.stamp(wx, wz, this.motion.heading);
        this.lastMark[index] = { x: wx, z: wz };
      }
    }
  }

  updateCamera(dt, snap = false) {
    const vr = this.engine.vr;
    if (vr?.active) {
      vr.rig.position.set(this.motion.x, 0, this.motion.z);
      vr.rig.rotation.y = this.motion.heading;
      if (vr.mode === 'phone' || vr.mode === 'cardboard') vr.camera.position.set(0.36, 1.42, 0.1);
      else vr.camera.position.set(0, this.engine.config.eyeHeight, 0);
      return;
    }
    const sin = Math.sin(this.motion.heading), cos = Math.cos(this.motion.heading);
    const speed = Math.abs(this.motion.longitudinalSpeed);
    const angle = this.motion.heading + this.lookYaw;
    const distance = this.flatWheelId ? 3.8 : 4.6 + Math.min(1.5, speed * 0.05);
    const height = 2.2 + this.lookPitch + Math.min(0.6, speed * 0.015);
    const camera = this.engine.camera;
    this.cameraTarget.set(
      this.motion.x - Math.sin(angle) * distance,
      height,
      this.motion.z - Math.cos(angle) * distance,
    );
    if (snap) this.chasePosition.copy(this.cameraTarget);
    else this.chasePosition.lerp(this.cameraTarget, 1 - Math.exp(-9 * dt));
    camera.position.copy(this.chasePosition);
    if (this.shake > 0.001) {
      camera.position.x += Math.sin(this.car.time * 53) * this.shake * 0.3;
      camera.position.y += Math.cos(this.car.time * 67) * this.shake * 0.2;
    }
    this.keepCameraClear(camera.position, distance);
    const lead = this.flatWheelId ? 0 : 1.35;
    this.lookTarget.set(this.motion.x + sin * lead, 1.05, this.motion.z + cos * lead);
    camera.lookAt(this.lookTarget);
  }

  keepCameraClear(position, distance) {
    let dx = position.x - this.motion.x, dz = position.z - this.motion.z;
    const length = Math.hypot(dx, dz);
    if (length > distance) {
      dx *= distance / length;
      dz *= distance / length;
      position.x = this.motion.x + dx;
      position.z = this.motion.z + dz;
    }
    const steps = Math.ceil(Math.min(length, distance) / 0.25);
    for (let i = 1; i <= steps; i++) {
      if (!this.engine.collision.blocked(this.motion.x + dx * i / steps, this.motion.z + dz * i / steps, 0.24))
        continue;
      position.x = this.motion.x + dx * (i - 1) / steps;
      position.z = this.motion.z + dz * (i - 1) / steps;
      return;
    }
  }

  crash(speed, nx, nz) {
    const severity = clamp((speed * 3.6 - CRASH_MIN_KMH) / 65, 0, 1);
    this.damage = Math.min(1, this.damage + 0.3 + severity * 0.55);
    this.car.setDamage(this.damage);
    const px = -nz, pz = nx;
    const dents = 2 + Math.round(severity * 4);
    let sideSum = 0;
    for (let i = 0; i < dents; i++) {
      const spread = (Math.random() - 0.5) * 1.8;
      const forward = 1.7 + Math.random() * 0.55;
      const point = this.car.addDent(
        new THREE.Vector3(
          this.motion.x + nx * forward + px * spread,
          0.6 + Math.random() * 0.4,
          this.motion.z + nz * forward + pz * spread,
        ),
        0.3 + severity * 0.7,
      );
      sideSum += point.z;
    }
    // O impacto contra a frente vira farol; contra a traseira, lanterna; raspão, retrovisor.
    const h = this.motion.heading;
    const frontal = nx * Math.sin(h) + nz * Math.cos(h);
    const zone = frontal > 0.35 ? 'front' : frontal < -0.35 ? 'rear' : 'side';
    this.car.damagePart(zone, sideSum >= 0 ? 1 : -1);
    if (speed * 3.6 > TIRE_PUNCTURE_KMH && !this.flatWheelId) {
      const lateral = nx * Math.cos(h) - nz * Math.sin(h);
      this.flatWheelId = `${frontal < 0 ? 'rear' : 'front'}-wheel-${lateral < 0 ? 'right' : 'left'}`;
      this.car.showFlatTire(this.flatWheelId, true);
      this.motion.vx = this.motion.vz = 0;
      this.motion.steer = 0;
      this.motion.syncAxes();
    }
    this.shake = 0.1 + severity * 0.22;
    this.crashCooldown = 0.9;
    if (this.damage >= LIMP_DAMAGE) this.motion.maxSpeed = LIMP_KMH / 3.6;
    this.onCrash?.(this.damage, Math.round(speed * 3.6));
  }

  finishWheelReplacement(wheelId) {
    if (this.active || !this.flatWheelId || wheelId !== this.flatWheelId) return false;
    this.car.showFlatTire(wheelId, false);
    this.flatWheelId = undefined;
    this.repair();
    return true;
  }

  punctureInspection() {
    const wheelId = this.flatWheelId;
    if (this.active || !wheelId) return null;
    return {
      name: 'Carro de testes · troca de pneu',
      root: this.car.group,
      vehicle: this.car.vehicle,
      wheelReplacement: {
        wheelId,
        label: this.flatWheelLabel,
        showSpare: () => this.car.showFlatTire(wheelId, false),
        complete: () => this.finishWheelReplacement(wheelId),
        restore: () => this.car.showFlatTire(wheelId, this.flatWheelId === wheelId),
      },
    };
  }

  repair() {
    if (!this.needsRepair) return false;
    // A conclusão depende de todos os danos da carroceria e da roda.
    if (this.flatWheelId || this.car.needsRepair) return false;
    this.damage = 0;
    this.shake = 0;
    this.car.settleRepair();
    this.motion.maxSpeed = this.baseMaxSpeed;
    this.onRepair?.();
    return true;
  }

  enter() {
    if (this.active || this.flatWheelId || !this.isNearby()) return false;
    this.active = true;
    this.nearby = false;
    this.setCollidersEnabled(false);
    this.engine.controls.clear();
    this.lookYaw = this.lookPitch = 0;
    this.engine.controls.onLook = (yaw, pitch) => {
      this.lookYaw = clamp(this.lookYaw - yaw, -1.2, 1.2);
      this.lookPitch = clamp(this.lookPitch + pitch, -0.65, 1.25);
    };
    this.engine.vrMovement?.reset();
    this.motion.vx = this.motion.vz = 0;
    this.motion.steer = 0;
    this.motion.syncAxes();
    this.updateCamera(0, true);
    if (['phone', 'cardboard'].includes(this.engine.vr?.mode)) this.engine.vr.recenter();
    return true;
  }

  findPlayerSpot() {
    const h = this.motion.heading, cos = Math.cos(h), sin = Math.sin(h);
    for (const [lx, lz] of [
      [-2.5, 0], [2.5, 0], [0, -3.4], [0, 3.4], [-2.9, 1.8], [2.9, 1.8],
      [-2.9, -1.8], [2.9, -1.8], [-3.8, 0], [3.8, 0], [0, -4.1], [0, 4.1],
    ]) {
      const x = this.motion.x + lx * cos + lz * sin;
      const z = this.motion.z - lx * sin + lz * cos;
      if (!this.engine.collision.blocked(x, z)) return { x, z };
    }
    return null;
  }

  exit() {
    if (!this.active) return false;
    const spot = this.findPlayerSpot();
    if (!spot) return false;
    this.active = false;
    this.engine.controls.onLook = undefined;
    this.motion.vx = this.motion.vz = 0;
    this.motion.syncAxes();
    this.car.update(0, { speed: 0, steer: 0 });
    this.setCollidersEnabled(true);
    this.updateCollider();
    this.engine.controls.clear();
    this.engine.vrMovement?.reset();
    if (this.engine.vr?.active) {
      this.engine.vr.rig.position.set(spot.x, 0, spot.z);
      this.engine.vr.camera.position.set(0, this.engine.config.eyeHeight, 0);
      return true;
    }
    this.engine.camera.position.set(spot.x, this.engine.config.eyeHeight, spot.z);
    const yaw = Math.atan2(-(this.motion.x - spot.x), -(this.motion.z - spot.z));
    this.engine.controls.yaw = yaw;
    this.engine.controls.pitch = -0.06;
    this.engine.controls.applyRotation();
    return true;
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    this.engine.controls.onLook = undefined;
    this.motion.vx = this.motion.vz = 0;
    this.motion.syncAxes();
    this.setCollidersEnabled(true);
    this.updateCollider();
    this.touchHandbrake = false;
  }

  reset() {
    const { spawn, heading } = this.engine.outdoor.layout;
    this.active = false;
    this.engine.controls.onLook = undefined;
    this.nearby = false;
    this.touchHandbrake = false;
    this.damage = 0;
    if (this.flatWheelId) this.car.showFlatTire(this.flatWheelId, false);
    this.flatWheelId = undefined;
    this.crashCooldown = 0;
    this.shake = 0;
    this.motion.setPose(spawn[0], spawn[1], heading);
    this.motion.maxSpeed = this.baseMaxSpeed;
    this.car.resetDamage();
    this.setCollidersEnabled(true);
    this.applyPose();
    this.updateCollider();
    this.car.update(0, { speed: 0, steer: 0 });
    this.marks.clear();
    this.smoke.clear();
    this.smokeTimer = 0;
    this.lastMark[0] = this.lastMark[1] = null;
  }

  placePlayerNearCar() {
    const spot = this.findPlayerSpot();
    if (!spot) return false;
    const yaw = Math.atan2(-(this.motion.x - spot.x), -(this.motion.z - spot.z));
    if (this.engine.vr?.active) {
      this.engine.vr.rig.position.set(spot.x, 0, spot.z);
      this.engine.vr.camera.position.set(0, this.engine.config.eyeHeight, 0);
      if (['phone', 'cardboard'].includes(this.engine.vr.mode)) this.engine.vr.recenter(yaw - this.engine.vr.rig.rotation.y);
      return true;
    }
    this.engine.camera.position.set(spot.x, this.engine.config.eyeHeight, spot.z);
    this.engine.controls.yaw = yaw;
    this.engine.controls.pitch = -0.08;
    this.engine.controls.applyRotation();
    return true;
  }

  releaseInputs() {
    this.touchHandbrake = false;
  }
}
