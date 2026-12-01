import * as THREE from 'three';

const GRAVITY = 9.8;
const GROUND = 0.13;

/** Pilha de três pneus de pista: imóvel até o carro bater, depois voa como corpo solto. */
export class TireStack {
  constructor({ x, z, collider, geometry, material, root }) {
    this.collider = collider;
    this.knocked = false;
    this.mesh = new THREE.InstancedMesh(geometry, material, 3);
    this.mesh.name = 'pilha de pneus';
    this.mesh.userData.static = false;
    this.mesh.castShadow = this.mesh.receiveShadow = false;
    this.dummy = new THREE.Object3D();
    this.spinAxis = new THREE.Vector3();
    this.spinStep = new THREE.Quaternion();
    this.bodies = Array.from({ length: 3 }, (_, index) => ({
      position: new THREE.Vector3(x, GROUND + index * 0.19, z),
      velocity: new THREE.Vector3(),
      quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, index * 0.5, 0)),
      spin: new THREE.Vector3(),
      resting: true,
    }));
    this.write();
    root.add(this.mesh);
  }

  write() {
    for (const [index, body] of this.bodies.entries()) {
      this.dummy.position.copy(body.position);
      this.dummy.quaternion.copy(body.quaternion);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(index, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  knock(dx, dz, speed = 0) {
    if (this.knocked) return false;
    this.knocked = true;
    this.collider.enabled = false;
    const length = Math.hypot(dx, dz) || 1;
    const nx = dx / length;
    const nz = dz / length;
    const push = Math.min(16, 3 + speed * 0.6);
    for (const body of this.bodies) {
      body.resting = false;
      body.velocity.set(
        nx * push * (0.6 + Math.random() * 0.7) + (Math.random() - 0.5) * 2.6,
        2.4 + Math.random() * 3.4 + speed * 0.12,
        nz * push * (0.6 + Math.random() * 0.7) + (Math.random() - 0.5) * 2.6,
      );
      body.spin
        .set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
        .normalize()
        .multiplyScalar(5 + Math.random() * 8);
    }
    return true;
  }

  update(dt) {
    if (!this.knocked) return;
    const h = Math.min(dt, 0.05);
    let moving = false;
    for (const body of this.bodies) {
      if (body.resting) continue;
      moving = true;
      body.velocity.y -= GRAVITY * h;
      body.position.addScaledVector(body.velocity, h);
      const spin = body.spin.length();
      if (spin > 0.001) {
        this.spinAxis.copy(body.spin).divideScalar(spin);
        this.spinStep.setFromAxisAngle(this.spinAxis, spin * h);
        body.quaternion.premultiply(this.spinStep).normalize();
      }
      if (body.position.y > GROUND) continue;
      body.position.y = GROUND;
      if (Math.abs(body.velocity.y) >= 1.2) {
        body.velocity.y = -body.velocity.y * 0.32;
        body.velocity.x *= 0.62;
        body.velocity.z *= 0.62;
        body.spin.multiplyScalar(0.6);
        continue;
      }
      body.resting = true;
      body.velocity.set(0, 0, 0);
      body.spin.set(0, 0, 0);
      body.quaternion.setFromEuler(new THREE.Euler(0, Math.random() * Math.PI * 2, 0));
    }
    if (moving) this.write();
  }
}
