import test from 'node:test';
import assert from 'node:assert/strict';
import { isGameplayKeyEvent } from '../src/utils/KeyboardInput.js';
import { VRInput } from '../src/vr/VRInput.js';

test('digitar código com 2 não dispara ferramenta; atalhos voltam fora do pareamento', () => {
  let dialogOpen = true;
  const document = { querySelector: () => (dialogOpen ? {} : null) };
  let equipped = false;
  const keydown = target => {
    const event = { code: 'Digit2', target };
    if (isGameplayKeyEvent(event) && event.code === 'Digit2') equipped = !equipped;
  };
  const input = { tagName: 'INPUT', ownerDocument: document };
  for (const digit of '202622') {
    if (digit === '2') keydown(input);
  }
  assert.equal(equipped, false);
  keydown({ tagName: 'BUTTON', ownerDocument: document });
  assert.equal(equipped, false);
  dialogOpen = false;
  keydown({ tagName: 'BODY', ownerDocument: document });
  assert.equal(equipped, true);
});

test('atalhos respeitam campos editáveis, composição e eventos já consumidos', () => {
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    assert.equal(isGameplayKeyEvent({ target: { tagName } }), false);
  }
  assert.equal(isGameplayKeyEvent({ target: { isContentEditable: true } }), false);
  assert.equal(isGameplayKeyEvent({ defaultPrevented: true }), false);
  assert.equal(isGameplayKeyEvent({ isComposing: true }), false);
});

test('VR não interage ou recentraliza enquanto o diálogo recebe o teclado', () => {
  const target = { addEventListener() {}, removeEventListener() {} };
  let dialogOpen = true;
  const document = { querySelector: () => (dialogOpen ? {} : null) };
  const actions = [];
  const input = new VRInput({
    target,
    onInteract: () => actions.push('interact'),
    onRecenter: () => actions.push('recenter'),
    onExit: () => actions.push('exit'),
  });
  input.setActive(true);
  for (const code of ['KeyW', 'KeyE', 'KeyR', 'Escape']) {
    input.onKeyDown({ code, target: { tagName: 'BUTTON', ownerDocument: document } });
  }
  assert.equal(input.keys.size, 0);
  assert.deepEqual(actions, []);
  dialogOpen = false;
  input.onKeyDown({ code: 'KeyE', target: { tagName: 'BODY', ownerDocument: document } });
  assert.deepEqual(actions, ['interact']);
  input.dispose();
});
