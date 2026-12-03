import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Shared corners keep glazing, pillars, roof and beltline joined at every edge.
export function createVehicleCabin({ body, trim, glass }) {
  const root = new THREE.Group();
  root.name = 'cabine-contínua';
  const batches = new Map();
  function quad(a, b, c, d, material) {
    const geometry = new THREE.BufferGeometry();
    // Both windings are baked so paint stays visible from inside without changing
    // the shared paint material to DoubleSide for the entire vehicle.
    const points = [...a, ...b, ...c, ...a, ...c, ...d];
    if (material !== glass) points.push(...c, ...b, ...a, ...d, ...c, ...a);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const uv = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
    if (material !== glass) uv.push(1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(geometry);
  }
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function framed(a, b, c, d, frontPillar = body, rearPillar = body, rearInset = 0.06) {
    const bottomLeft = mix(a, b, 0.065),
      bottomRight = mix(b, a, rearInset);
    const topLeft = mix(d, c, 0.065),
      topRight = mix(c, d, rearInset);
    const ia = mix(bottomLeft, topLeft, 0.07),
      ib = mix(bottomRight, topRight, 0.07);
    const ic = mix(topRight, bottomRight, 0.06),
      id = mix(topLeft, bottomLeft, 0.06);
    quad(a, b, ib, ia, trim);
    quad(b, c, ic, ib, rearPillar);
    quad(c, d, id, ic, body);
    quad(d, a, ia, id, frontPillar);
    quad(ia, ib, ic, id, glass);
  }
  const lower = [
    [-0.99, 1.19, 0.73],
    [0.32, 1.2, 0.75],
    [1.47, 1.235, 0.73],
  ];
  const upper = [
    [-0.43, 1.61, 0.625],
    [0.29, 1.654, 0.66],
    [1.16, 1.608, 0.625],
  ];
  const mirrored = (point, side) => [point[0], point[1], point[2] * side];
  for (const side of [-1, 1]) {
    const [a, b, c] = lower.map(point => mirrored(point, side));
    const [d, e, f] = upper.map(point => mirrored(point, side));
    const shoulder = [
      [-1.06, 1.045, side * 0.826],
      [0.32, 1.072, side * 0.843],
      [1.6, 1.083, side * 0.826],
    ];
    framed(a, b, e, d, body, trim, 0.035);
    framed(b, c, f, e, trim, body, 0.18);
    quad(shoulder[0], shoulder[1], b, a, body);
    quad(shoulder[1], shoulder[2], c, b, body);
  }
  for (const index of [0, 2]) {
    const a = lower[index];
    const b = upper[index];
    framed(mirrored(a, -1), a, b, mirrored(b, -1), trim, trim);
    if (index === 0) {
      const shoulder = [-1.06, 1.045, 0.826];
      quad(mirrored(shoulder, -1), shoulder, a, mirrored(a, -1), body);
    }
  }
  // A curvatura do teto compartilha normais entre faixas, com bordas nos vidros.
  const roof = new THREE.BufferGeometry();
  const rib = [-1, -0.74, -0.4, 0, 0.4, 0.74, 1];
  const positions = [],
    textureUV = [],
    triangles = [];
  upper.forEach(([x, y, z], row) => {
    rib.forEach((u, col) => {
      positions.push(x, y + (row === 1 ? 0.029 * (1 - u ** 2) : 0), u * z);
      textureUV.push(row / (upper.length - 1), (1 + u) / 2);
      if (row === upper.length - 1 || col === rib.length - 1) return;
      const a = row * rib.length + col,
        b = a + 1,
        c = a + rib.length,
        d = c + 1;
      triangles.push(a, b, c, b, d, c);
    });
  });
  roof.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(textureUV, 2));
  roof.setIndex(triangles);
  roof.computeVertexNormals();
  const roofInterior = roof.clone();
  for (let i = 0; i < triangles.length; i += 3) {
    [triangles[i + 1], triangles[i + 2]] = [triangles[i + 2], triangles[i + 1]];
  }
  roofInterior.setIndex(triangles);
  roofInterior.computeVertexNormals();
  batches.get(body).push(roof.toNonIndexed(), roofInterior.toNonIndexed());
  roof.dispose();
  roofInterior.dispose();
  for (const [material, geometries] of batches) {
    const geometry = mergeGeometries(geometries, false);
    for (const part of geometries) part.dispose();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = material === glass ? 'vidros-ajustados' : 'junções-da-cabine';
    root.add(mesh);
  }
  return root;
}
