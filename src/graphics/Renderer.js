import * as THREE from 'three';
import { graphicsPreset } from './QualityPresets.js';

export function createRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.setAttribute(
    'aria-label',
    'Oficina tridimensional. Use WASD para caminhar e o mouse para olhar.',
  );
  container.appendChild(renderer.domElement);
  return renderer;
}

export function applyRendererQuality(renderer, quality, pixelRatio = globalThis.devicePixelRatio || 1, vr) {
  const preset = graphicsPreset(quality);
  const ratio = Math.min(pixelRatio, preset.pixelRatioLimit);
  if (vr?.entered) vr.setBasePixelRatio(ratio);
  else if (renderer.getPixelRatio?.() !== ratio) renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = preset.shadowSize > 0;
}

export function applyLightShadow(light, size, maxSize) {
  light.castShadow = size > 0;
  const resolution = Math.min(size, maxSize);
  if (size > 0 && light.shadow.mapSize.x === resolution) return;
  light.shadow.map?.dispose();
  light.shadow.map = null;
  if (size > 0) light.shadow.mapSize.setScalar(resolution);
}

export function applyTextureQuality(scene, surfaceMaps, preset, maxAnisotropy) {
  for (const [material, maps] of surfaceMaps) {
    for (const [slot, texture] of Object.entries(maps)) {
      const next = preset.surfaceDetail ? texture : null;
      if (material[slot] === next) continue;
      material[slot] = next;
      material.needsUpdate = true;
    }
  }
  const materials = new Set();
  scene.traverse(object => {
    if (Array.isArray(object.material)) object.material.forEach(material => materials.add(material));
    else if (object.material) materials.add(object.material);
  });
  const anisotropy = Math.max(1, Math.min(maxAnisotropy, preset.anisotropy));
  for (const material of materials) {
    if (!material) continue;
    for (const texture of Object.values(material)) {
      if (!texture?.isTexture || texture.isRenderTargetTexture || texture.isVideoTexture) continue;
      const mipmapped = texture.generateMipmaps || texture.mipmaps?.length > 1;
      if (!mipmapped || texture.anisotropy === anisotropy) continue;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
    }
  }
}
