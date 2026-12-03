import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { rearPanelX } from './VehicleExterior.js';

const LAMPS = {
  farol: {
    direction: -1,
    mount: [-2.025, 0.902, 0.548],
    outline: [
      [-0.204, -0.081],
      [0.095, -0.109],
      [0.223, -0.014],
      [0.176, 0.082],
      [-0.188, 0.065],
    ],
    wrap: 0.37,
    rake: 0.22,
  },
  lanterna: {
    direction: 1,
    mount: [rearPanelX(1.012, 0.707), 1.012, 0.707],
    outline: [
      [-0.106, -0.15],
      [0.081, -0.126],
      [0.108, 0.032],
      [0.032, 0.156],
      [-0.085, 0.131],
    ],
    surface: rearPanelX,
  },
};

function mark(mesh, role, pick = 'lights') {
  mesh.name = role;
  mesh.userData.inspectionPart = pick;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function lampSurface(spec, y, z) {
  if (spec.surface) {
    const [x, height, width] = spec.mount;
    return spec.surface(y + height, z + width) - x;
  }
  return -spec.direction * (spec.wrap * z + spec.rake * y);
}

function lampGeometry(spec, side, contour, depth, zOffset = 0, yOffset = 0, inset = 0) {
  const { direction } = spec;
  const shape = new THREE.Shape(
    contour.map(([z, y]) => new THREE.Vector2(-direction * side * (z + zOffset), y + yOffset)),
  );
  const geometry = depth
    ? new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelSegments: 1,
        bevelSize: 0.008,
        bevelThickness: 0.006,
        curveSegments: 1,
      })
    : new THREE.ShapeGeometry(shape, 1);
  geometry.rotateY((direction * Math.PI) / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i),
      z = position.getZ(i);
    position.setX(i, position.getX(i) + direction * inset + lampSurface(spec, y, side * z));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function roundedLampSection(zSize, ySize) {
  const z = zSize / 2,
    y = ySize / 2;
  return [
    [-z, -0.62 * y],
    [-0.68 * z, -y],
    [z, -0.72 * y],
    [z, 0.58 * y],
    [0.7 * z, y],
    [-z, 0.65 * y],
  ];
}

function createLamp(kind, side, trim, lensMaterial, indicator, reflector) {
  const spec = LAMPS[kind];
  const group = new THREE.Group();
  group.name = kind === 'farol' ? 'conjunto óptico dianteiro' : 'lanterna vertical';
  group.position.set(spec.mount[0], spec.mount[1], side * spec.mount[2]);
  const shell = mark(
    new THREE.Mesh(lampGeometry(spec, side, spec.outline, 0.027), trim),
    'alojamento óptico',
  );
  const lens = mark(
    new THREE.Mesh(
      lampGeometry(
        spec,
        side,
        spec.outline.map(([z, y]) => [z * 0.88, y * 0.82]),
        0.019,
        0,
        0,
        0.02,
      ),
      lensMaterial,
    ),
    'lente',
  );
  // O ponto de seleção fica na superfície da lente, inclusive quando o conjunto sai para a bandeja.
  lens.position.x = spec.direction * 0.075;
  lens.geometry.translate(-lens.position.x, 0, 0);
  group.add(shell, lens);
  const section = (material, z, y, width, height, name) => {
    const optical = mark(
      new THREE.Mesh(lampGeometry(spec, side, roundedLampSection(width, height), 0, z, y, 0.048), material),
      name,
    );
    group.add(optical);
  };
  if (kind === 'farol') {
    section(reflector, -0.113, 0.006, 0.126, 0.071, 'refletor principal');
    section(reflector, -0.115, -0.053, 0.108, 0.008, 'vinco inferior do refletor');
    section(indicator, 0.128, 0.013, 0.098, 0.056, 'indicador dianteiro');
  } else {
    section(indicator, 0.001, 0.074, 0.124, 0.039, 'indicador traseiro');
    section(reflector, -0.015, -0.076, 0.123, 0.038, 'marcha a ré');
  }
  return group;
}

function createMirror(side, trim, mirrorGlass) {
  const group = new THREE.Group();
  group.name = 'retrovisor externo';
  group.position.set(-0.728, 1.212, side * 0.92);
  group.rotation.y = -side * 0.12;
  const housing = mark(
    new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.126, 0.185, 1, 0.035), trim),
    'carcaça do retrovisor',
    'mirror',
  );
  const mirrorShape = new THREE.Shape(
    roundedLampSection(0.142, 0.088).map(([z, y]) => new THREE.Vector2(-z, y)),
  );
  const mirrorFace = new THREE.ShapeGeometry(mirrorShape, 1).rotateY(Math.PI / 2);
  const lens = mark(new THREE.Mesh(mirrorFace, mirrorGlass), 'espelho externo', 'mirror');
  lens.position.set(0.091, 0.003, side * 0.014);
  const base = mark(
    new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.068, 0.111), trim),
    'base do retrovisor',
    'mirror',
  );
  base.position.set(-0.018, -0.038, -side * 0.095);
  group.add(housing, lens, base);
  return group;
}

export function createServiceTrim(parent, { trim, rear, headlight, indicator }) {
  const reflector = new THREE.MeshStandardMaterial({ color: '#a9bcc2', roughness: 0.23, metalness: 0.52 });
  const mirror = new THREE.MeshStandardMaterial({ color: '#a2b4bc', roughness: 0.14, metalness: 0.66 });
  const stations = { farol: new Map(), lanterna: new Map(), retrovisor: new Map() };
  for (const side of [-1, 1]) {
    const head = createLamp('farol', side, trim, headlight, indicator, reflector);
    const tail = createLamp('lanterna', side, trim, rear, indicator, reflector);
    const rearview = createMirror(side, trim, mirror);
    parent.add(head, tail, rearview);
    stations.farol.set(side, head);
    stations.lanterna.set(side, tail);
    stations.retrovisor.set(side, rearview);
  }
  return stations;
}

export function createLensFractures(kind, side) {
  const spec = LAMPS[kind];
  const path =
    kind === 'retrovisor'
      ? [
          [-0.051, 0.025],
          [-0.017, 0.006],
          [0.014, 0.018],
          [0.061, -0.032],
        ]
      : kind === 'farol'
        ? [
            [-0.156, 0.025],
            [-0.062, -0.044],
            [0.028, -0.021],
            [0.128, 0.043],
          ]
        : [
            [-0.079, 0.082],
            [-0.027, 0.039],
            [0.023, 0.012],
            [0.06, -0.087],
          ];
  const points = [];
  const location = ([z, y], offset) =>
    spec
      ? [spec.direction * 0.055 + lampSurface(spec, y + offset, z), y + offset, side * z]
      : [0.1, y + offset, side * (z + 0.014)];
  for (let i = 1; i < path.length; i++) {
    points.push(
      ...location(path[i - 1], 0),
      ...location(path[i], 0),
      ...location(path[i], 0.009),
      ...location(path[i - 1], 0),
      ...location(path[i], 0.009),
      ...location(path[i - 1], 0.009),
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: '#20242a', side: THREE.DoubleSide }),
  );
}
