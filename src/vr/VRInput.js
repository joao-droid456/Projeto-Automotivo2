import { isGameplayKeyEvent } from '../utils/KeyboardInput.js';

const HELD_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Space',
]);
const ACTION_CODES = new Set(['KeyE', 'KeyR', 'Escape']);

function applyDeadzone(value, deadzone = 0.15) {
  if (Math.abs(value) <= deadzone) return 0;
  return Math.max(-1, Math.min(1, value));
}

export class VRInput {
  constructor({
    target = globalThis,
    canvas = target.document?.querySelector?.('canvas'),
    onInteract = () => {},
    onRecenter = () => {},
    onExit = () => {},
    onTap = () => {},
  } = {}) {
    this.target = target;
    this.canvas = canvas;
    this.onInteract = onInteract;
    this.onRecenter = onRecenter;
    this.onExit = onExit;
    this.onTap = onTap;
    this.keys = new Set();
    this.move = { x: 0, y: 0 };
    this.active = false;
    this.previousButtons = [];
    this.gamepadConnected = false;
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onBlur = () => {
      this.keys.clear();
      this.move.x = this.move.y = 0;
      this.previousButtons = [];
      this.gamepadConnected = false;
    };
    this.onVisibilityChange = () => {
      if (target.document?.hidden) this.onBlur();
    };
    target.addEventListener('blur', this.onBlur);
    target.document?.addEventListener('visibilitychange', this.onVisibilityChange);
    target.addEventListener('keydown', this.onKeyDown, { capture: true });
    target.addEventListener('keyup', this.onKeyUp);
    (canvas || target).addEventListener('pointerdown', this.onPointerDown);
  }

  setActive(active) {
    this.active = Boolean(active);
    if (!this.active) {
      this.keys.clear();
      this.move.x = this.move.y = 0;
      this.previousButtons = [];
      this.gamepadConnected = false;
    }
  }

  hasExternalInput() {
    return this.keys.size > 0 || this.gamepadConnected;
  }

  onKeyDown(event) {
    if (!this.active || !isGameplayKeyEvent(event)) return;
    if (HELD_CODES.has(event.code)) {
      event.preventDefault?.();
      this.keys.add(event.code);
      return;
    }
    if (!ACTION_CODES.has(event.code) || event.repeat) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    if (event.code === 'KeyE') this.onInteract();
    else if (event.code === 'KeyR') this.onRecenter();
    else if (event.code === 'Escape') this.onExit();
  }

  onKeyUp(event) {
    this.keys.delete(event.code);
  }

  onPointerDown(event) {
    if (this.active && event.button === 0 && event.isPrimary !== false) this.onTap();
  }

  update() {
    if (!this.active) return this.move;
    const x =
      Number(this.keys.has('KeyD') || this.keys.has('ArrowRight')) -
      Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
    const y =
      Number(this.keys.has('KeyS') || this.keys.has('ArrowDown')) -
      Number(this.keys.has('KeyW') || this.keys.has('ArrowUp'));
    this.move.x = x;
    this.move.y = y;
    const gamepads = this.target.navigator?.getGamepads?.() || [];
    const pad = gamepads.find(Boolean);
    this.gamepadConnected = Boolean(pad);
    if (!pad) {
      this.previousButtons = [];
      return this.move;
    }
    this.move.x += applyDeadzone(pad.axes?.[0] || 0);
    this.move.y += applyDeadzone(pad.axes?.[1] || 0);
    const length = Math.hypot(this.move.x, this.move.y);
    if (length > 1) {
      this.move.x /= length;
      this.move.y /= length;
    }
    const pressed = button => Boolean(button?.pressed || button?.value > 0.5);
    const interact = pressed(pad.buttons?.[0]);
    const recenter = pressed(pad.buttons?.[1]);
    const exit = pressed(pad.buttons?.[9]);
    if (interact && !this.previousButtons[0]) this.onInteract();
    if (recenter && !this.previousButtons[1]) this.onRecenter();
    if (exit && !this.previousButtons[9]) this.onExit();
    this.previousButtons[0] = interact;
    this.previousButtons[1] = recenter;
    this.previousButtons[9] = exit;
    return this.move;
  }

  dispose() {
    this.setActive(false);
    this.target.removeEventListener('keydown', this.onKeyDown, { capture: true });
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
    this.target.document?.removeEventListener('visibilitychange', this.onVisibilityChange);
    (this.canvas || this.target).removeEventListener('pointerdown', this.onPointerDown);
  }
}
