// Metros e unidades tan(ângulo). Perfil neutro, não uma calibração de headset.
export const DEFAULT_VIEWER_PROFILE = Object.freeze({
  ipd: 0.064,
  screenWidth: 0.12,
  lensSeparation: 0.064,
  lensDistance: 0.042,
  lensCenterY: 0.5,
  aperture: 0.024,
  maxFov: 45,
  k1: 0,
  k2: 0,
});
const limits = {
  ipd: [0.05, 0.078],
  screenWidth: [0.095, 0.18],
  lensSeparation: [0.05, 0.078],
  lensDistance: [0.03, 0.065],
  lensCenterY: [0.3, 0.7],
  aperture: [0.012, 0.032],
  maxFov: [30, 55],
  k1: [0, 0.8],
  k2: [0, 0.8],
};
export function normalizeViewerProfile(profile = {}) {
  const result = {};
  for (const [key, [min, max]] of Object.entries(limits)) {
    const value = profile?.[key];
    result[key] = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : DEFAULT_VIEWER_PROFILE[key];
  }
  return result;
}
export function distortRadius(radius, profile) {
  const r2 = radius * radius;
  return radius * (1 + profile.k1 * r2 + profile.k2 * r2 * r2);
}
export function getEyeOptics(profile, width, height, eye) {
  const screenHeight = (profile.screenWidth * height) / Math.max(width, 1);
  const halfWidth = profile.screenWidth / 2;
  const lensX =
    eye === 'left' ? (profile.screenWidth - profile.lensSeparation) / 2 : profile.lensSeparation / 2;
  const center = [lensX / halfWidth, profile.lensCenterY];
  const screen = [halfWidth / profile.lensDistance, screenHeight / profile.lensDistance];
  const maxTan = Math.tan((profile.maxFov * Math.PI) / 180);
  const bound = distance => Math.min(maxTan, distortRadius(distance / profile.lensDistance, profile));
  return {
    center,
    screen,
    tangents: [
      bound(lensX),
      bound(halfWidth - lensX),
      bound(screenHeight * profile.lensCenterY),
      bound(screenHeight * (1 - profile.lensCenterY)),
    ],
    radius: profile.aperture / profile.lensDistance,
  };
}
export function screenToEyeUV(optics, profile, u, v) {
  const x = (u - optics.center[0]) * optics.screen[0];
  const y = (v - optics.center[1]) * optics.screen[1];
  const r2 = x * x + y * y;
  const factor = 1 + profile.k1 * r2 + profile.k2 * r2 * r2;
  const [left, right, bottom, top] = optics.tangents;
  return [(x * factor + left) / (left + right), (y * factor + bottom) / (bottom + top)];
}
const storageKey = 'oficina.mobile-vr.viewer.v1';
export function loadViewerProfile(storage, fallback = DEFAULT_VIEWER_PROFILE) {
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) || 'null');
    if (Number.isFinite(saved?.screenWidth)) return normalizeViewerProfile(saved);
  } catch {
    /* Perfil ausente, inválido ou inacessível. */
  }
  return fallback && normalizeViewerProfile(fallback);
}
export function saveViewerProfile(storage, profile) {
  try {
    storage?.setItem(storageKey, JSON.stringify(normalizeViewerProfile(profile)));
    return Boolean(storage);
  } catch {
    return false;
  }
}
