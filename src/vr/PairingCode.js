const prefixes = { offer: 'OFICINA-CONVITE-', answer: 'OFICINA-RESPOSTA-' };

export function encodePairingCode({ type, sdp }) {
  const bytes = new globalThis.TextEncoder().encode(sdp);
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join('');
  return (
    prefixes[type] + globalThis.btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  );
}

export function decodePairingCode(text, expected) {
  const trimmed = text.trim();
  if (!trimmed)
    throw new Error(expected === 'offer' ? 'Cole o convite do PC.' : 'Cole a resposta do celular.');

  let description;
  try {
    if (trimmed.startsWith('{')) {
      description = JSON.parse(trimmed);
    } else {
      const compact = trimmed.replace(/\s/g, '');
      const type = Object.keys(prefixes).find(key => compact.startsWith(prefixes[key]));
      if (!type || compact.length > 70000) throw new Error();
      if (type !== expected) description = { type };
      else {
        const encoded = compact.slice(prefixes[type].length).replaceAll('-', '+').replaceAll('_', '/');
        const bytes = Uint8Array.from(globalThis.atob(encoded), char => char.charCodeAt(0));
        description = { type, sdp: new globalThis.TextDecoder('utf-8', { fatal: true }).decode(bytes) };
      }
    }
  } catch {
    throw new Error('O código está incompleto ou foi alterado. Use o botão Copiar no outro aparelho.');
  }

  if (description?.type in prefixes && description.type !== expected) {
    throw new Error(
      expected === 'offer' ? 'Aqui vai o convite gerado no PC.' : 'Aqui vai a resposta gerada no celular.',
    );
  }
  if (
    description?.type !== expected ||
    typeof description.sdp !== 'string' ||
    description.sdp.length > 50000 ||
    !/^v=0\r?\n/.test(description.sdp) ||
    !/^m=/m.test(description.sdp)
  ) {
    throw new Error('O código está incompleto ou foi alterado. Use o botão Copiar no outro aparelho.');
  }
  return { type: expected, sdp: description.sdp };
}
