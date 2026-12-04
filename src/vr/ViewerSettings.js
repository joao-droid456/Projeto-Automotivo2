import { DEFAULT_VIEWER_PROFILE } from './ViewerProfile.js';

export function openViewerSettings(vr, onClose = () => {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'viewer-settings';
  dialog.setAttribute('aria-labelledby', 'viewer-title');
  dialog.innerHTML = `
    <form>
      <h2 id="viewer-title">Ajustar óculos VR</h2>
      <p>Ajuste com o celular fora dos óculos. O perfil inicial é genérico: a medida das lentes e da tela determina o alinhamento.</p>
      <label>Distância entre seus olhos — IPD (mm)<input name="ipd" type="number" min="50" max="78" step="0.5" required></label>
      <label>Largura da área iluminada da tela na horizontal (mm)<input name="screenWidth" type="number" min="95" max="180" step="0.5" required></label>
      <label>Distância entre os centros das lentes (mm)<input name="lensSeparation" type="number" min="50" max="78" step="0.5" required></label>
      <label>Distância entre a tela e as lentes (mm)<input name="lensDistance" type="number" min="30" max="65" step="0.5" required></label>
      <details><summary>Ajustes ópticos avançados</summary>
        <p>Use coeficientes fornecidos para seu visor. Zero mantém a correção radial neutra.</p>
        <label>Coeficiente radial k1<input name="k1" type="number" min="0" max="0.8" step="0.001" required></label>
        <label>Coeficiente radial k2<input name="k2" type="number" min="0" max="0.8" step="0.001" required></label>
        <label>Centro vertical das lentes (% a partir da base)<input name="lensCenterY" type="number" min="30" max="70" step="0.5" required></label>
        <label>Raio da abertura visível (mm)<input name="aperture" type="number" min="12" max="32" step="0.5" required></label>
        <label>Limite angular por lado (graus)<input name="maxFov" type="number" min="30" max="55" step="1" required></label>
        <label class="viewer-checkbox"><input name="swapped" type="checkbox"> Inverter olhos (somente diagnóstico)</label>
      </details>
      <p>Na grade, a cruz central deve se unir em uma imagem. Os ajustes ficam salvos quando o navegador permite.</p>
      <div class="viewer-actions">
        <button type="submit" value="apply">Aplicar e ver oficina</button>
        <button type="submit" value="grid">Aplicar e ver grade</button>
        <button type="button" data-reset>Restaurar perfil genérico</button>
        <button type="button" data-close>Cancelar</button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  const factors = {
    ipd: 1000,
    screenWidth: 1000,
    lensSeparation: 1000,
    lensDistance: 1000,
    lensCenterY: 100,
    aperture: 1000,
    maxFov: 1,
    k1: 1,
    k2: 1,
  };
  const fill = profile => {
    for (const [name, factor] of Object.entries(factors))
      form.elements[name].value = Number((profile[name] * factor).toFixed(4));
  };
  fill(vr.stereo.profile);
  form.elements.swapped.checked = vr.stereo.eyesSwapped;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    dialog.close();
    dialog.remove();
    onClose();
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const profile = {};
    for (const [name, factor] of Object.entries(factors))
      profile[name] = form.elements[name].valueAsNumber / factor;
    vr.configureViewer(profile);
    vr.stereo.setEyesSwapped(form.elements.swapped.checked);
    vr.stereo.setCalibration(event.submitter?.value === 'grid');
    close();
  });
  dialog.querySelector('[data-reset]').addEventListener('click', () => {
    fill(DEFAULT_VIEWER_PROFILE);
    form.elements.swapped.checked = false;
  });
  dialog.querySelector('[data-close]').addEventListener('click', close);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
  return close;
}
