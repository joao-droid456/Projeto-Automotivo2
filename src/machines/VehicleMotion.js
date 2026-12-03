const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const damp = (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt));

const MAX_FORWARD = 41.7; // 150 km/h
const MAX_REVERSE = 8.5;
const ENGINE_POWER = 4.6; // aceleração inicial; cai com o quadrado da velocidade
const LOW_SPEED_TURN_RADIUS = 6 / 2.05; // raio de esterço máximo no limite de baixa velocidade (m)
const TRACK_CORNER_SPEED = 50 / 3.6;
// Raio de curvatura no meio da Bézier quadrática de 16 m usada nas curvas da pista.
const TRACK_CORNER_RADIUS = 16 / Math.SQRT2;
const CORNER_TURN_ACCELERATION =
  TRACK_CORNER_SPEED ** 2 / Math.sqrt(TRACK_CORNER_RADIUS ** 2 - LOW_SPEED_TURN_RADIUS ** 2);
const TOP_SPEED_TURN_ACCELERATION = 8; // m/s² a esterço máximo
const HANDBRAKE_TURN_BONUS = 3; // margem adicional do modelo arcade ao derrapar
const ANALOG_STEER_RESPONSE = 9;
const KEYBOARD_STEER_RESPONSE = Math.log(10) / 0.12; // 90% da mudança de esterço em 120 ms

/**
 * Movimento arcade no plano XZ, com derrapagem lateral. Sem dependências de
 * renderização para poder ser verificado com testes determinísticos.
 * Frente local = +Z; direita local = -X.
 */
export class VehicleMotion {
  constructor({ position = [0, 0], heading = 0 } = {}) {
    this.x = position[0] ?? 0;
    this.z = position[1] ?? 0;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.steer = 0;
    this.keyboardSteering = false;
    this.longitudinalSpeed = 0;
    this.lateralSpeed = 0;
    this.drifting = false;
    this.maxSpeed = MAX_FORWARD;
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  get speedKmh() {
    return Math.abs(this.longitudinalSpeed) * 3.6;
  }

  get gear() {
    if (this.longitudinalSpeed < -0.4) return 'R';
    if (Math.abs(this.longitudinalSpeed) < 0.4) return 'N';
    return 'D';
  }

  setPose(x, z, heading = this.heading) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = this.vz = this.steer = 0;
    this.keyboardSteering = false;
    this.longitudinalSpeed = this.lateralSpeed = 0;
    this.drifting = false;
  }

  syncAxes() {
    const sin = Math.sin(this.heading),
      cos = Math.cos(this.heading);
    this.longitudinalSpeed = this.vx * sin + this.vz * cos;
    this.lateralSpeed = this.vx * cos - this.vz * sin;
    this.drifting = this.driftingNow();
  }

  driftingNow() {
    return Math.abs(this.lateralSpeed) > 2.4 && Math.abs(this.longitudinalSpeed) > 3;
  }

  step(dt, input = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    const h = Math.min(dt, 0.05);
    const throttle = clamp(Number(input.throttle) || 0, -1, 1);
    const steerInput = clamp(Number(input.steer) || 0, -1, 1);
    const handbrake = input.handbrake === true;
    // Ao soltar o comando, o retorno ao centro mantém a resposta do último controle usado.
    if (steerInput !== 0) this.keyboardSteering = input.keyboardSteering === true;
    const steerResponse = this.keyboardSteering ? KEYBOARD_STEER_RESPONSE : ANALOG_STEER_RESPONSE;
    this.steer = damp(this.steer, steerInput, steerResponse, h);

    let sin = Math.sin(this.heading),
      cos = Math.cos(this.heading);
    let long = this.vx * sin + this.vz * cos;
    let lat = this.vx * cos - this.vz * sin;

    if (throttle > 0) {
      // Curva de potência: forte no início e progressivamente mais fraca perto de 150 km/h.
      const headroom = Math.max(0, 1 - (long / (MAX_FORWARD * 1.35)) ** 2);
      long += (long < -0.5 ? 26 : ENGINE_POWER * headroom) * throttle * h;
    } else if (throttle < 0) long += (long > 0.5 ? 26 : 7.5) * throttle * h;
    const drag = (0.3 + 0.0009 * long * long + Math.abs(lat) * (handbrake ? 0.12 : 0.05)) * h;
    long -= Math.sign(long) * Math.min(Math.abs(long), drag);
    if (handbrake) long -= Math.sign(long) * Math.min(Math.abs(long), 1.8 * h);
    if (throttle === 0 && Math.abs(long) < 0.25) long = 0;
    long = clamp(long, -MAX_REVERSE, Math.max(-MAX_REVERSE, Math.min(MAX_FORWARD, this.maxSpeed)));

    const speed = Math.abs(long);
    const requestedRate = handbrake
      ? (3.6 * Math.min(1, speed / 4)) / (1 + speed * 0.022)
      : speed / LOW_SPEED_TURN_RADIUS;
    // Suaviza a transição entre a capacidade de curva da pista e a estabilidade na velocidade máxima.
    const speedBlend = clamp((speed - TRACK_CORNER_SPEED) / (MAX_FORWARD - TRACK_CORNER_SPEED), 0, 1);
    const blend = speedBlend ** 2 * (3 - 2 * speedBlend);
    const turnAcceleration =
      CORNER_TURN_ACCELERATION +
      (TOP_SPEED_TURN_ACCELERATION - CORNER_TURN_ACCELERATION) * blend +
      (handbrake ? HANDBRAKE_TURN_BONUS : 0);
    const steerRate = requestedRate / Math.hypot(1, (speed * requestedRate) / turnAcceleration);
    // Esterço positivo (D) vira à direita do motorista: -X local.
    this.heading -= this.steer * steerRate * Math.sign(long) * h;

    // Mantém a velocidade do mundo e mede o escorregamento nos novos eixos.
    const oldSin = sin,
      oldCos = cos;
    const worldX = oldSin * long + oldCos * lat;
    const worldZ = oldCos * long - oldSin * lat;
    sin = Math.sin(this.heading);
    cos = Math.cos(this.heading);
    long = worldX * sin + worldZ * cos;
    lat = worldX * cos - worldZ * sin;

    const grip = (handbrake ? 2.6 : 15) / (1 + Math.abs(lat) * 0.04);
    lat *= Math.exp(-grip * h);
    lat = clamp(lat, -10, 10);

    this.vx = sin * long + cos * lat;
    this.vz = cos * long - sin * lat;
    this.x += this.vx * h;
    this.z += this.vz * h;
    this.longitudinalSpeed = long;
    this.lateralSpeed = lat;
    this.drifting = this.driftingNow();
    return true;
  }
}
