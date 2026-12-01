export function getVRCapabilities(env = globalThis) {
  const secureContext = env.isSecureContext !== false;
  const xr = env.navigator?.xr;
  const webXR = typeof xr?.requestSession === 'function' && typeof xr?.isSessionSupported === 'function';
  const deviceOrientation = typeof env.DeviceOrientationEvent !== 'undefined';
  const coarsePointer =
    env.matchMedia?.('(pointer: coarse)')?.matches ?? (env.navigator?.maxTouchPoints ?? 0) > 0;
  return {
    secureContext,
    webXR,
    deviceOrientation,
    coarsePointer,
    canUseWebXR: secureContext && webXR,
    canUsePhone: secureContext && deviceOrientation && coarsePointer,
    canUseCardboard: secureContext && deviceOrientation,
  };
}

export async function detectVRSupport(env = globalThis) {
  const capabilities = getVRCapabilities(env);
  let immersiveVR = false;
  if (capabilities.canUseWebXR) {
    try {
      immersiveVR = await env.navigator.xr.isSessionSupported('immersive-vr');
    } catch {
      immersiveVR = false;
    }
  }
  const canUseWebXR = capabilities.canUseWebXR && immersiveVR;
  return {
    ...capabilities,
    immersiveVR,
    canUseWebXR,
    recommended: canUseWebXR
      ? 'webxr'
      : capabilities.canUsePhone
        ? 'phone'
        : capabilities.canUseCardboard
          ? 'cardboard'
          : null,
  };
}
