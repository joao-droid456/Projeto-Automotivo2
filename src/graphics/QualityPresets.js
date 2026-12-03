export const DEFAULT_GRAPHICS_QUALITY = 'medium';

export const GRAPHICS_PRESETS = {
  low: {
    id: 'low',
    label: 'Baixa – Melhor performance',
    description: 'Renderização mais leve, alcance reduzido e sombras de contato.',
    pixelRatioLimit: 0.75,
    shadowSize: 0,
    reflectionSize: 0,
    reflectionIntensity: 0,
    anisotropy: 1,
    surfaceDetail: false,
    indoorDistance: 65,
    outdoorDistance: 115,
    outdoorFog: 0.032,
    horizon: false,
    fillLights: 0,
    smokeDensity: 0,
  },
  medium: {
    id: 'medium',
    label: 'Média – Equilibrada',
    description: 'Sombras e reflexos em resolução intermediária, com efeitos moderados.',
    pixelRatioLimit: 1.5,
    shadowSize: 1024,
    reflectionSize: 128,
    reflectionIntensity: 0.25,
    anisotropy: 4,
    surfaceDetail: true,
    indoorDistance: 100,
    outdoorDistance: 200,
    outdoorFog: 0.022,
    horizon: true,
    fillLights: 1,
    smokeDensity: 0.5,
  },
  high: {
    id: 'high',
    label: 'Alta – Gráficos máximos',
    description: 'Sombras e reflexos mais definidos, texturas nítidas, iluminação e efeitos completos.',
    pixelRatioLimit: 2,
    shadowSize: 2048,
    reflectionSize: 256,
    reflectionIntensity: 0.4,
    anisotropy: Infinity,
    surfaceDetail: true,
    indoorDistance: 140,
    outdoorDistance: 320,
    outdoorFog: 0.014,
    horizon: true,
    fillLights: 2,
    smokeDensity: 1,
  },
};

export function graphicsPreset(quality) {
  return GRAPHICS_PRESETS[
    typeof quality === 'string' && Object.hasOwn(GRAPHICS_PRESETS, quality)
      ? quality
      : DEFAULT_GRAPHICS_QUALITY
  ];
}
