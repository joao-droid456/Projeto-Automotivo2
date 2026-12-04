export function isGameplayKeyEvent(event) {
  const target = event.target;
  if (event.defaultPrevented || event.isComposing) return false;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '') || target?.isContentEditable) {
    return false;
  }
  if (target?.closest?.('dialog[open]')) return false;
  const document = target?.ownerDocument || globalThis.document;
  return !document?.querySelector?.('dialog[open]');
}
