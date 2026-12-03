import test from 'node:test';
import assert from 'node:assert/strict';
import { AppUI } from '../src/ui/AppUI.js';

test('interface oferece o modo celular em tela cheia quando sensores e toque estão disponíveis', () => {
  const original = globalThis.document;
  const nodes = new Map();
  const root = {
    set innerHTML(html) {
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        nodes.set(id, { hidden: true, disabled: true });
      }
    },
  };
  globalThis.document = { getElementById: id => nodes.get(id) ?? null, addEventListener() {} };
  try {
    const ui = new AppUI(root);
    ui.setVRSupport({
      secureContext: true,
      canUseWebXR: false,
      canUsePhone: true,
      canUseCardboard: true,
    });
    assert.equal(nodes.get('enter-vr').disabled, false);
    assert.equal(nodes.get('enter-vr').hidden, false);
    ui.setVRSupport({ canUsePhone: false, canUseWebXR: true, canUseCardboard: true });
    assert.equal(nodes.get('enter-vr').hidden, true);
    assert.equal(nodes.get('enter-vr').disabled, true);
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});
test('aproximar, operar e sair do elevador atualiza o HUD sem interromper os quadros', () => {
  const original = globalThis.document;
  const nodes = new Map();
  const root = {
    set innerHTML(html) {
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        const classes = new Set();
        nodes.set(id, {
          textContent: '',
          classList: {
            toggle(name, force) {
              force ? classes.add(name) : classes.delete(name);
            },
            contains(name) {
              return classes.has(name);
            },
          },
        });
      }
    },
  };
  globalThis.document = { getElementById: id => nodes.get(id) ?? null, addEventListener() {} };
  try {
    const ui = new AppUI(root);
    const target = { data: { name: 'Elevador 1', type: 'lift' }, actionLabel: 'E / tocar para subir' };
    for (let frame = 0; frame < 120; frame++) ui.updateInteraction(target, true);
    assert.equal(nodes.get('target-name').textContent, 'Elevador 1');
    assert.equal(nodes.get('target-action').textContent, target.actionLabel);
    assert.equal(nodes.get('interact').classList.contains('hidden'), false);
    target.actionLabel = 'Em movimento · aguarde';
    ui.updateInteraction(target, true);
    assert.equal(nodes.get('target-action').textContent, target.actionLabel);
    ui.updateInteraction({ data: { name: 'Bancada', type: 'equipment' } }, true);
    assert.equal(nodes.get('target-action').textContent, 'Conhecer equipamento · demonstração');
    ui.updateInteraction(null, true);
    assert.equal(nodes.get('interact').classList.contains('hidden'), true);
    ui.updateInteraction(target, false);
    assert.equal(nodes.get('interact').classList.contains('hidden'), true);
    const driving = { active: true, motion: { speedKmh: 42, gear: 'D' } };
    ui.updateDrive(driving);
    assert.equal(nodes.get('drive-speed').textContent, '042');
    ui.updateRepair({ nearby: true, active: true, dents: 2, parts: [] });
    assert.equal(nodes.get('repair-card').classList.contains('hidden'), false);
    assert.match(nodes.get('repair-dents').textContent, /2 amassados/);
    assert.equal(nodes.get('repair-part').textContent, '✓ Peças em ordem');
    ui.updateRepair({ nearby: true, active: false, dents: 0, parts: [
      { kind: 'farol', label: 'Farol dianteiro esquerdo', state: 'damaged', bolts: 0 },
      { kind: 'lanterna', label: 'Lanterna traseira direita', state: 'damaged', bolts: 1 },
    ] });
    assert.match(nodes.get('repair-dents').textContent, /Lataria em ordem/);
    assert.match(nodes.get('repair-part').textContent, /Farol dianteiro esquerdo · troca manual/);
    assert.match(nodes.get('repair-part').textContent, /Lanterna traseira direita: soltar parafusos 1\/3/);
    assert.match(nodes.get('repair-tip').textContent, /E ou toque em Interagir/);
    ui.updateRepair({ nearby: false, active: false, dents: 2, parts: [] });
    assert.equal(nodes.get('repair-card').classList.contains('hidden'), true);
    ui.updateDrive(null);
    assert.equal(nodes.get('drive-hud').classList.contains('hidden'), true);
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});
