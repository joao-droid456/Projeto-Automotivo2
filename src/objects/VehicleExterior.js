import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createVehicleCabin } from './VehicleCabin.js';

// X longitudinal, dianteira em -X. As caixas de roda seguem os eixos originais.
const FLANK = [
  [-2.015, 0.91, 0.713],
  [-1.82, 0.989, 0.796],
  [-1.54, 1.019, 0.821],
  [-1.06, 1.045, 0.826],
  [0.32, 1.072, 0.843],
  [1.6, 1.083, 0.826],
  [1.82, 1.078, 0.793],
  [2.006, 0.97, 0.704],
];
const WHEEL_AXLES = [-1.24, 1.21];
const ARCH_RADIUS = 0.463;
const CROSS_SECTION = [-1, -0.86, -0.67, -0.34, 0, 0.34, 0.67, 0.86, 1];
const HOOD_PROFILE = [
  [-2.015, 0.957, 0.704],
  [-1.87, 0.994, 0.765],
  [-1.55, 1.023, 0.8],
  [-1.22, 1.049, 0.815],
  [-0.95, 1.072, 0.817],
];
const REAR_PROFILE = [
  [0.4, 2.013, 0.723, 0.14],
  [0.48, 2.092, 0.817, 0.14],
  [0.64, 2.123, 0.836, 0.13],
  [0.78, 2.077, 0.813, 0.12],
  [0.935, 2.045, 0.803, 0.1],
  [1.043, 2.012, 0.79, 0.1],
  [1.151, 1.947, 0.755, 0.085],
  [1.203, 1.768, 0.738, 0.065],
  [1.235, 1.47, 0.73, 0],
];

function grid(rows, reverse = false) {
  const columns = rows[0].length;
  const positions = rows.flat(2);
  const uv = [];
  const indices = [];
  for (let row = 0; row < rows.length; row++) {
    for (let column = 0; column < columns; column++) {
      uv.push(row / (rows.length - 1), column / (columns - 1));
      if (row === rows.length - 1 || column === columns - 1) continue;
      const a = row * columns + column,
        b = a + 1,
        c = a + columns,
        d = c + 1;
      indices.push(...(reverse ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function shoulder(x) {
  const index = FLANK.findIndex(([end]) => x <= end);
  if (index < 1) return index === 0 ? FLANK[0].slice(1) : FLANK.at(-1).slice(1);
  const [a, ya, za] = FLANK[index - 1];
  const [b, yb, zb] = FLANK[index];
  const t = (x - a) / (b - a);
  return [THREE.MathUtils.lerp(ya, yb, t), THREE.MathUtils.lerp(za, zb, t)];
}

function sideSection(x) {
  const [top, width] = shoulder(x);
  const wheelOffset = Math.min(...WHEEL_AXLES.map(axle => Math.abs(axle - x)));
  const arch = Math.sqrt(Math.max(0, ARCH_RADIUS ** 2 - wheelOffset ** 2));
  const bottom = 0.407 + arch;
  const flare = 0.076 * (arch / ARCH_RADIUS) ** 2;
  return [
    [bottom, width - 0.014 + flare],
    [bottom + (top - bottom) * 0.27, width + 0.028 + flare * 0.48],
    [bottom + (top - bottom) * 0.76, width + 0.033],
    [top, width],
  ];
}

function onSide(x, y, side, offset = 0.004) {
  const section = sideSection(x);
  const upper = section.findIndex(([height]) => y <= height);
  const z =
    upper <= 0
      ? section[upper === 0 ? 0 : section.length - 1][1]
      : THREE.MathUtils.lerp(
          section[upper - 1][1],
          section[upper][1],
          (y - section[upper - 1][0]) / (section[upper][0] - section[upper - 1][0]),
        );
  return [x, y, side * (z + offset)];
}

function sideSkin(side) {
  const stations = new Set(FLANK.map(([x]) => x));
  for (const x of [-1.7, -0.72, -0.4, 0, 0.68, 0.88, 1.48, 1.68]) stations.add(x);
  for (const axle of WHEEL_AXLES) {
    for (let i = 0; i <= 12; i++) stations.add(axle - ARCH_RADIUS * Math.cos((i / 12) * Math.PI));
  }
  const rows = [...stations].sort((a, b) => a - b).map(x => sideSection(x).map(([y, z]) => [x, y, z * side]));
  return grid(rows, side < 0);
}

function wheelLiner(axle, side) {
  const rows = Array.from({ length: 13 }, (_, index) => {
    const angle = (index / 12) * Math.PI;
    const x = axle - ARCH_RADIUS * Math.cos(angle);
    const [y, z] = sideSection(x)[0];
    return [
      [x, y - 0.004, side * (z - 0.006)],
      [x, y - 0.004, side * 0.67],
      [x, 0.394, side * 0.67],
    ];
  });
  return grid(rows, side > 0);
}

// A lente traseira repete a curvatura da tampa nos mesmos pontos de referência.
export function rearPanelX(y, z) {
  const upper = REAR_PROFILE.findIndex(([height]) => y <= height);
  const faceX = ([, reach, width, wrap]) => reach - wrap * (Math.abs(z) / width) ** 2.6;
  if (upper <= 0) return faceX(REAR_PROFILE[upper === 0 ? 0 : REAR_PROFILE.length - 1]);
  const a = REAR_PROFILE[upper - 1],
    b = REAR_PROFILE[upper];
  return THREE.MathUtils.lerp(faceX(a), faceX(b), (y - a[0]) / (b[0] - a[0]));
}

function endSkin(direction, profile) {
  return grid(
    profile.map(([y, reach, width, wrap]) =>
      CROSS_SECTION.map(u => [direction * (reach - wrap * Math.abs(u) ** 2.6), y, u * width]),
    ),
    direction < 0,
  );
}

export function createHoodSkin(body) {
  const rows = HOOD_PROFILE.map(([x, y, z], row) =>
    CROSS_SECTION.map(u => [
      x + (row === 0 ? 0.045 * u ** 2 : 0),
      y + 0.036 * (1 - u ** 2) + (Math.abs(u) === 0.67 ? 0.008 : 0),
      u * z,
    ]),
  );
  const geometry = grid(rows, true);
  geometry.translate(0.94, -1.08, 0);
  const hood = new THREE.Mesh(geometry, body);
  hood.name = 'capô com nervuras longitudinais';
  hood.castShadow = hood.receiveShadow = true;
  return hood;
}

// Fixed detail shares draws with the painted shell and the cabin.
export function createVehicleExterior({ body, trim, metal, glass, brake, fixedWipers = true }) {
  const root = new THREE.Group();
  root.name = 'carroceria do hatch';
  const batches = new Map();
  const accent = body.isMeshPhysicalMaterial
    ? new THREE.MeshStandardMaterial({ color: '#79858a', roughness: 0.27, metalness: 0.62 })
    : metal;
  function add(geometry, material) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (geometry !== flat) geometry.dispose();
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(flat);
  }
  function box(size, position, material = trim, rotation = [0, 0, 0]) {
    const geometry = new THREE.BoxGeometry(...size);
    geometry
      .rotateX(rotation[0])
      .rotateY(rotation[1])
      .rotateZ(rotation[2])
      .translate(...position);
    add(geometry, material);
  }
  function seam(points, width, side) {
    const rows = points.flatMap(([x, y], index) => {
      if (index === points.length - 1) return [];
      const dx = points[index + 1][0] - x,
        dy = points[index + 1][1] - y;
      const scale = width / (2 * Math.hypot(dx, dy));
      return Array.from({ length: 5 }, (_, step) => {
        const t = step / 4;
        const px = x + dx * t,
          py = y + dy * t;
        return [
          onSide(px + dy * scale, py - dx * scale, side),
          onSide(px - dy * scale, py + dx * scale, side),
        ];
      });
    });
    add(grid(rows, side < 0), trim);
  }
  for (const mesh of createVehicleCabin({ body, trim, glass }).children) add(mesh.geometry, mesh.material);

  for (const side of [-1, 1]) {
    add(sideSkin(side), body);
    const fender = HOOD_PROFILE.map(([x, y, z], index) => {
      const edge = index === 0 ? x + 0.045 : x;
      const [height, width] = shoulder(edge);
      return [
        [edge, y - 0.004, side * (z + 0.004)],
        [edge, height, side * width],
      ];
    });
    add(grid(fender, side > 0), body);
    const quarterPanel = REAR_PROFILE.slice(4)
      .reverse()
      .map(([y, reach, width, wrap], index) => {
        const x = reach - wrap;
        const edge = index === 0 ? 1.6 : index === 4 ? 2.006 : x;
        const [height, shoulderWidth] = shoulder(edge);
        return [
          [x, y, side * width],
          [edge, height, side * shoulderWidth],
        ];
      });
    add(grid(quarterPanel, side > 0), body);
    for (const axle of WHEEL_AXLES) add(wheelLiner(axle, side), trim);
    seam(
      [
        [-0.99, 1.037],
        [-0.84, 0.82],
        [-0.71, 0.54],
        [-0.64, 0.479],
        [0.42, 0.479],
        [0.83, 0.542],
        [0.929, 0.76],
        [1.016, 0.907],
        [1.16, 1.064],
      ],
      0.009,
      side,
    );
    seam(
      [
        [0.31, 0.48],
        [0.32, 0.76],
        [0.322, 1.062],
      ],
      0.009,
      side,
    );
    box([1.63, 0.043, 0.044], [-0.01, 0.471, side * 0.822], body);
    for (const x of [0.145, 0.96]) {
      box([0.147, 0.038, 0.022], onSide(x, 0.977, side, 0.007));
      box([0.119, 0.016, 0.018], onSide(x, 0.986, side, 0.022), body);
    }
    box([0.102, 0.032, 0.016], onSide(-1.5, 0.947, side, 0.002), accent);
  }
  box([0.148, 0.119, 0.009], onSide(1.54, 0.965, -1)); // portinhola
  box([0.135, 0.106, 0.013], onSide(1.54, 0.965, -1, 0.008), body);

  // Para-choques arredondados em seção, com extremos recolhidos para os arcos.
  add(
    endSkin(-1, [
      [0.39, 1.99, 0.71, 0.11],
      [0.48, 2.085, 0.817, 0.12],
      [0.61, 2.112, 0.838, 0.13],
      [0.77, 2.083, 0.815, 0.12],
      [0.91, 2.014, 0.714, 0.08],
      [0.958, 2.02, 0.704, 0.05],
    ]),
    body,
  );
  add(endSkin(1, REAR_PROFILE), body);
  // Grade bipartida e entrada inferior, com a travessa na cor da pintura.
  const grille = [
    [0.761, 2.091, 0.39, 0.025],
    [0.814, 2.08, 0.418, 0.034],
    [0.922, 2.051, 0.355, 0.022],
  ];
  add(endSkin(-1, grille), trim);
  add(
    endSkin(-1, [
      [0.846, 2.093, 0.393, 0.025],
      [0.872, 2.085, 0.386, 0.025],
    ]),
    body,
  );
  for (const y of [0.78, 0.808, 0.896]) {
    const x = y > 0.88 ? -2.067 : -2.096;
    box([0.014, 0.006, y > 0.88 ? 0.65 : 0.74], [x, y, 0], accent);
  }
  add(
    endSkin(-1, [
      [0.473, 2.096, 0.456, 0.03],
      [0.586, 2.124, 0.573, 0.064],
      [0.629, 2.121, 0.534, 0.062],
    ]),
    trim,
  );
  for (const y of [0.51, 0.55, 0.592]) box([0.012, 0.007, 0.84], [-2.111, y, 0], accent);
  for (const side of [-1, 1]) {
    box([0.018, 0.071, 0.11], [-2.033, 0.537, side * 0.678], trim, [0, side * 0.3, 0]);
    box([0.015, 0.035, 0.123], [2.037, 0.57, side * 0.687], brake, [0, -side * 0.24, 0]);
  }
  box([0.016, 0.135, 0.41], [-2.104, 0.713, 0]);
  box([0.015, 0.093, 0.335], [-2.115, 0.712, 0], metal);
  box([0.017, 0.144, 0.43], [2.097, 0.777, 0]);
  box([0.018, 0.097, 0.35], [2.112, 0.777, 0], metal);
  box([0.021, 0.033, 0.21], [2.032, 0.948, 0]); // puxador da tampa
  box([0.02, 0.026, 0.27], [1.23, 1.575, 0], brake, [0, 0, -0.46]);
  box([0.032, 0.022, 0.46], [1.414, 1.291, 0.03], trim, [0, -0.14, -0.43]);
  for (let i = 0; i < 4; i++) {
    const y = 1.286 + i * 0.061;
    const x = 1.47 - (y - 1.235) * (0.31 / 0.373) + 0.007;
    box([0.004, 0.002, 1.18 - i * 0.035], [x, y, 0], accent);
  }
  if (fixedWipers) {
    for (const z of [-0.3, 0.3]) box([0.019, 0.019, 0.47], [-0.935, 1.24, z], trim, [0, 0.16, 0]);
  }
  for (const [material, geometries] of batches) {
    const merged = mergeGeometries(geometries, false);
    geometries.forEach(geometry => geometry.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = material === glass ? 'vidros do hatch' : 'painéis e detalhes exteriores';
    mesh.castShadow = material !== glass;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  return root;
}
