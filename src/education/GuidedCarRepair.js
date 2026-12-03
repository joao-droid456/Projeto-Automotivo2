const HEADLIGHT_STEPS = [
  [
    'isolate',
    'Isolar o circuito',
    'Confira a lente trincada. Desligue as luzes e a ignição antes de mexer no chicote.',
  ],
  [
    'disconnect',
    'Soltar o conector',
    'Clique na trava do conector. Segure pelo corpo do plugue para proteger os fios.',
  ],
  [
    'loosen',
    'Liberar as fixações',
    'Clique nos dois fixadores com a chave de soquete. Eles sustentam o conjunto no alojamento.',
  ],
  [
    'remove',
    'Retirar o farol',
    'Clique no farol trincado para puxar o conjunto livre e apoiá-lo na bandeja.',
  ],
  [
    'collect',
    'Pegar a peça de reposição',
    'Clique no farol novo na bandeja. O conjunto corresponde ao lado que está em reparo.',
  ],
  [
    'seat',
    'Assentar o farol',
    'Clique no alojamento vazio para alinhar as guias e encaixar a peça antes de apertar.',
  ],
  [
    'tighten',
    'Fixar o conjunto',
    'Clique nos dois fixadores com a chave de soquete. Eles mantêm o farol na posição do encaixe.',
  ],
  [
    'connect',
    'Reconectar o chicote',
    'Clique no plugue para travá-lo. A conexão firme permite que o circuito alimente o farol.',
  ],
  [
    'test',
    'Testar a luz',
    'Acione a luz de teste. Verifique se o farol acende. Em um veículo real, o alinhamento do facho também deve ser conferido.',
  ],
  ['complete', 'Troca concluída', 'O farol de reposição está instalado e acendeu durante o teste.'],
];

/** Progressão das ações do farol. A sessão 3D fornece os alvos de cada etapa. */
export class GuidedCarRepair {
  constructor(car) {
    this.headlights = new Map(
      car.components
        .filter(part => part.kind === 'farol' && part.state === 'damaged')
        .map(part => [part, { index: 0, fasteners: new Set(), finished: new Set() }]),
    );
  }

  step(part) {
    const progress = this.headlights.get(part);
    const [id, title, instruction] = HEADLIGHT_STEPS[progress.index];
    return {
      id,
      title,
      instruction,
      fasteners: progress.fasteners,
      finished: progress.finished,
      number: progress.index + 1,
      total: HEADLIGHT_STEPS.length - 1,
    };
  }

  act(part, action, fastener) {
    const progress = this.headlights.get(part);
    if (!progress || action === 'complete' || HEADLIGHT_STEPS[progress.index][0] !== action) return false;
    if (action === 'loosen' || action === 'tighten') {
      if ((fastener !== 0 && fastener !== 1) || progress.fasteners.has(fastener)) return false;
      progress.fasteners.add(fastener);
      if (progress.fasteners.size < 2) return true;
      progress.fasteners.clear();
    }
    progress.finished.add(action);
    progress.index++;
    return true;
  }
}
