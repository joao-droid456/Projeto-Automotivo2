import * as THREE from 'three';
import { Vehicle } from '../objects/Vehicle.js';
import { VehicleLift } from '../objects/VehicleLift.js';
import { batchStaticWorld } from './StaticBatching.js';

export function buildWorkshopProps(root, kit, m, collision, config, coveredVehicles = []) {
  const { box, repeat, beam, pipe } = kit, r = config.reconstruction;
  // Âncoras de parede acompanham a ampliação do galpão (base: 20 m de largura).
  const k = config.width / 20;
  const lifts = [];
  const wheels = new THREE.CylinderGeometry(0.055, 0.055, 0.035, 10);
  const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 20);
  function cylinder(name, radius, length, pos, material, axis = 'y') {
    const mesh = new THREE.Mesh(cylinderGeo, material); mesh.name = name; mesh.scale.set(radius, length, radius); mesh.position.set(...pos);
    if (axis === 'z') mesh.rotation.x = Math.PI / 2; if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    mesh.castShadow = mesh.receiveShadow = true; mesh.userData.static = true; root.add(mesh); return mesh;
  }
  function caster(x, z) {
    const mesh = new THREE.Mesh(wheels, m.rubber); mesh.rotation.z = Math.PI / 2; mesh.position.set(x, 0.057, z); mesh.castShadow = true; mesh.userData.static = true; root.add(mesh);
    repeat([0.035, 0.08, 0.035], [x, 0.105, z], m.metal);
  }
  function bench(position, size, drawers = false) {
    const [x, , z] = position, [w, h, d] = size;
    box('bancada de referência — aproximada', [w, 0.07, d], [x, h, z], m.worktop);
    box('volume de colisão da bancada', [0.001, 0.001, 0.001], [x, 0.3, z], m.dark).visible = false;
    collision.addBox(x, z, w, d, 'bancada de referência');
    for (const dx of [-w / 2 + 0.08, w / 2 - 0.08]) for (const dz of [-d / 2 + 0.08, d / 2 - 0.08]) box('pé quadrado de bancada', [0.07, h, 0.07], [x + dx, h / 2, z + dz], m.sill);
    box('prateleira de bancada', [w - 0.1, 0.04, d - 0.08], [x, 0.24, z], m.sill);
    if (drawers) {
      box('caixa do gaveteiro', [w * 0.45, h * 0.65, d - 0.13], [x + w / 4, h * 0.57, z], m.sill);
      for (let i = 0; i < 3; i++) {
        box('frente de gaveta', [w * 0.43, 0.14, 0.025], [x + w / 4, 0.38 + i * 0.18, z + d / 2], m.lowerWall);
        box('puxador de gaveta', [0.22, 0.035, 0.04], [x + w / 4, 0.42 + i * 0.18, z + d / 2 + 0.035], m.metal);
      }
    }
  }
  r.benches.forEach((b, i) => bench(b.position, b.size, true));
  // Bancada azul/cinza contínua junto à face do laboratório, foto 7.
  const lab = r.lab, sideX = lab.center[0] + lab.size[0] / 2 + 0.48;
  box('bancada lateral azul', [0.78, 0.055, 6], [sideX, 0.92, lab.center[2] + 0.7], m.worktop);
  collision.addBox(sideX, lab.center[2] + 0.7, 0.8, 6, 'armários laboratório');
  for (let z = lab.center[2] - 2.1; z < lab.center[2] + 3.6; z += 0.75) {
    box('módulo azul', [0.7, 0.78, 0.72], [sideX, 0.45, z], m.blue);
    box('porta cinza de armário baixo', [0.025, 0.67, 0.62], [sideX + 0.37, 0.46, z], m.lowerWall);
    box('puxador lateral', [0.05, 0.18, 0.025], [sideX + 0.4, 0.5, z - 0.22], m.frame);
  }
  // Silhuetas dos conjuntos em cavaletes: peças não identificadas, sem função inventada.
  for (const { position: [x, , z], variant } of r.engineStands) {
    const standMaterial = variant === 2 ? m.red : m.green;
    box('base de cavalete de motor', [0.9, 0.055, 0.78], [x, 0.15, z], m.sill);
    for (const dx of [-0.35, 0.35]) for (const dz of [-0.29, 0.29]) caster(x + dx, z + dz);
    box('coluna de cavalete', [0.13, 0.88, 0.13], [x + 0.21, 0.62, z], standMaterial);
    beam('escora do cavalete', [x + 0.21, 0.2, z + 0.24], [x + 0.21, 0.72, z], 0.055, standMaterial);
    cylinder('cabeçote giratório do suporte', 0.09, 0.3, [x + 0.12, 1.08, z], standMaterial, 'x');
    box('bloco de motor aproximado', [0.58, 0.37, 0.46], [x - 0.1, 1.12, z], m.dark);
    box('cabeçote aproximado', [0.62, 0.16, 0.48], [x - 0.1, 1.38, z], m.metal);
    box('tampa superior do conjunto', [0.6, 0.09, 0.31], [x - 0.1, 1.5, z], m.dark);
    box('cárter aproximado', [0.47, 0.14, 0.37], [x - 0.1, 0.86, z], m.metal);
    for (let j = 0; j < 5; j++) repeat([0.025, 0.3, 0.49], [x - 0.35 + j * 0.12, 1.15, z], m.sill);
    for (let j = 0; j < 4; j++) {
      pipe('curva de coletor', [[x - 0.32 + j * 0.14, 1.32, z + 0.2], [x - 0.32 + j * 0.14, 1.23, z + 0.36], [x - 0.32 + j * 0.14, 1.07, z + 0.38]], 0.025, m.metal);
    }
    cylinder('polia do conjunto', 0.13, 0.045, [x - 0.1, 1.07, z - 0.29], m.dark, 'z');
    cylinder('polia auxiliar', 0.065, 0.05, [x + 0.12, 1.34, z - 0.29], m.metal, 'z');
    cylinder('alternador aproximado', 0.08, 0.14, [x - 0.35, 1.03, z + 0.22], m.metal, 'z');
    collision.addBox(x, z, 0.98, 0.95, 'conjunto em suporte');
  }
  // Dois postos de elevação visíveis nas fotos 6/7. Apenas cenográficos.
  for (const { position: [x, , z], color, oilProfile } of r.lifts) {
    const moving = new THREE.Group(); root.add(moving);
    const colliders = [];
    for (const side of [-1, 1]) {
      const px = x + side * 1.57;
      box('base de elevador azul', [0.58, 0.065, 0.7], [px, 0.035, z], m.liftBlue);
      box('coluna de elevador azul', [0.27, 3.28, 0.33], [px, 1.7, z], m.liftBlue, true);
      box('capa superior do elevador', [0.52, 0.15, 0.48], [px, 3.39, z], m.liftBlue);
      box('guia metálica do elevador', [0.035, 2.7, 0.06], [px - side * 0.16, 1.65, z], m.metal);
      for (const direction of [-1, 1]) {
        const arm = box('braço recolhido do elevador', [1.0, 0.09, 0.15], [px - side * 0.45, 0.16, z + direction * 0.5], m.liftBlue);
        arm.rotation.y = side * direction * 0.5;
        moving.attach(arm);
        const pad = box('apoio de borracha do elevador', [0.18, 0.15, 0.22], [x + side * 0.72, 0.28, z + direction * 0.72], m.rubber);
        moving.attach(pad);
        colliders.push(collision.addBox(px - side * 0.45, z + direction * 0.5, 0.95, 0.65, 'braço baixo do elevador'));
      }
    }
    const car = new Vehicle([x, 0, z], { color, displayOnly: true, serviceable: true });
    // Consolidate within the car: batches then travel with the lift instead
    // of becoming hundreds of separate draws or being baked into the room.
    batchStaticWorld(car.group, 0, 2);
    car.group.rotation.y = Math.PI / 2; root.add(car.group);
    moving.attach(car.group);
    moving.traverse(o => { o.userData.static = false; });
    moving.userData.dynamic = true;
    const button = box('bot?o do elevador', [0.22, 0.22, 0.12], [x - 1.57, 1.22, z + 0.25], m.green.clone());
    button.userData.static = false;
    colliders.push(collision.addBox(x, z, 2.02, 4.3, 'veículo claro aproximado'));
    const lift = new VehicleLift(lifts.length + 1, moving, button, colliders, config.eyeHeight + 0.1); lifts.push(lift);
    lift.vehicle = car;
    lift.oilProfile = oilProfile || (lifts.length === 1 ? 'corolla' : 'hb20');
    lift.vehicleCentered = true; lift.supportsLocked = true; lift.engineOff = true;
    // Carrinho didático creme em primeiro plano, foto 6.
    const cabinetZ = z - 3.4;
    box('armário didático creme', [1.05, 1.5, 0.5], [x + 0.25, 0.86, cabinetZ], m.cream, true);
    box('interior escuro do armário', [0.82, 1.19, 0.018], [x + 0.25, 0.88, cabinetZ + 0.26], m.dark);
    box('vidro do armário', [0.85, 1.24, 0.018], [x + 0.25, 0.88, cabinetZ + 0.29], m.interiorGlass);
    for (let i = 0; i < 5; i++) {
      box('componente de painel não identificado', [0.12, 0.12, 0.08], [x - 0.05 + i % 3 * 0.24, 0.55 + Math.floor(i / 3) * 0.5, cabinetZ + 0.3], m.frame);
      pipe('cabo do painel didático', [[x - 0.05 + i % 3 * 0.24, 0.55 + Math.floor(i / 3) * 0.5, cabinetZ + 0.32], [x - 0.11 + i % 3 * 0.24, 0.35, cabinetZ + 0.33]], 0.005, i % 2 ? m.red : m.yellow);
    }
    for (const dx of [-0.4, 0.4]) for (const dz of [-0.18, 0.18]) caster(x + 0.25 + dx, cabinetZ + dz);
  }
  for (const c of r.coveredCars) {
    const cover = coveredCar(c.length, m.cover, m.rubber); cover.position.fromArray(c.position); root.add(cover);
    cover.userData.inspectionPart = 'cover';
    coveredVehicles.push({ id: `coberto-${coveredVehicles.length + 1}`, name: `Veículo coberto ${coveredVehicles.length + 1}`, root: cover, inspectionModel: c.inspectionModel });
    collision.addBox(c.position[0], c.position[2], 2.02, c.length, 'veículo coberto');
  }
  // Prateleira verde e ventilador, confirmados em 1/11.
  // Faces internas reais: itens de parede usam afastamentos fixos do revestimento.
  const wallX = config.width / 2 - 0.11, wallZ = -config.depth / 2 + 0.11;
  const shelfX = -0.25 * k, shelfZ = wallZ + 0.47;
  for (const x of [shelfX - 0.7, shelfX + 0.7]) for (const z of [shelfZ - 0.22, shelfZ + 0.22]) repeat([0.035, 1.8, 0.035], [x, 0.92, z], m.green);
  for (const y of [0.18, 0.7, 1.2, 1.75]) {
    box('prateleira verde', [1.45, 0.04, 0.53], [shelfX, y, shelfZ], m.green);
    if (y < 1.7) for (let i = 0; i < 4; i++) cylinder('componente guardado aproximado', 0.09, 0.13, [shelfX - 0.5 + i * 0.32, y + 0.1, shelfZ], m.metal, 'z');
  }
  collision.addBox(shelfX, shelfZ, 1.5, 0.6, 'estante verde');
  const fan = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.008, 6, 40), m.dark); fan.position.set(shelfX, 2.5, wallZ + 0.19); root.add(fan);
  for (let i = 0; i < 12; i++) {
    const angle = i / 12 * Math.PI;
    beam('grade de ventilador', [shelfX - Math.sin(angle) * 0.26, 2.5 - Math.cos(angle) * 0.26, wallZ + 0.18], [shelfX + Math.sin(angle) * 0.26, 2.5 + Math.cos(angle) * 0.26, wallZ + 0.18], 0.006, m.frame);
  }
  for (let i = 0; i < 3; i++) { const blade = box('pá de ventilador', [0.1, 0.24, 0.025], [shelfX + Math.sin(i * Math.PI * 2 / 3) * 0.11, 2.5 + Math.cos(i * Math.PI * 2 / 3) * 0.11, wallZ + 0.21], m.dark); blade.rotation.z = -i * Math.PI * 2 / 3; }
  // Quadro de armazenamento de persiana, foto 14. Sem copiar material institucional.
  box('moldura azul da persiana', [0.12, 1.0, 2.2], [wallX - 0.09, 2.3, -9.0 * k], m.blue);
  box('fundo da persiana', [0.07, 0.86, 2.04], [wallX - 0.17, 2.3, -9.0 * k], m.frame);
  for (let y = 1.91; y < 2.7; y += 0.085) repeat([0.05, 0.035, 2.02], [wallX - 0.23, y, -9.0 * k], m.metal);
  for (const z of [-11.3, -12.6]) {
    box('moldura de quadro técnico', [0.04, 0.7, 0.85], [wallX - 0.04, 2.35, z * k], m.frame);
    box('quadro técnico — grafismo aproximado', [0.02, 0.63, 0.78], [wallX - 0.08, 2.35, z * k], m.paper);
    for (let i = 0; i < 5; i++) repeat([0.005, 0.012, 0.55], [wallX - 0.10, 2.13 + i * 0.1, z * k], m.blue);
  }
  // Tubulações altas e descidas identificadas, não percursos de rede certificados.
  for (const [y, material, radius] of [[4.65, m.yellow, 0.043], [4.28, m.red, 0.05], [4.45, m.turquoise, 0.018]]) {
    pipe('tubulação longitudinal leste', [[wallX - 0.13, y * k, -14.7 * k], [wallX - 0.13, y * k, 14.7 * k]], radius, material);
    pipe('tubulação sobre janelas dos motores', [[-0.15 * k, y * k, wallZ + 0.13], [wallX - 0.13, y * k, wallZ + 0.13]], radius, material);
  }
  for (const x of [0.05, 3.25, 6.55]) pipe('descida amarela do setor de motores', [[x * k, 4.65 * k, wallZ + 0.15], [x * k, 3.97 * k, wallZ + 0.15], [x * k, 3.78 * k, wallZ + 0.29], [x * k, 1.4, wallZ + 0.29]], 0.03, m.yellow);
  for (const z of [-10.1, -2.5, 6.8]) pipe('descida amarela com desvio', [[wallX - 0.15, 4.65 * k, z * k], [wallX - 0.15, 3.97 * k, z * k], [wallX - 0.29, 3.78 * k, z * k], [wallX - 0.29, 1.4, z * k]], 0.03, m.yellow);
  box('eletrocalha leste', [0.3, 0.045, config.depth - 0.6], [wallX - 0.19, 4.03 * k, 0], m.frame);
  for (let z = -14.7 * k; z < 14.7 * k; z += 0.16) repeat([0.32, 0.06, 0.025], [wallX - 0.19, 4.06 * k, z], m.frame);
  for (const z of [-11, 0, 10]) {
    box('eletrocalha transversal', [config.width - 0.5, 0.045, 0.25], [0, 4.55 * k, z * k], m.frame);
    for (let x = -9.5 * k; x < 9.5 * k; x += 0.16) repeat([0.025, 0.06, 0.27], [x, 4.58 * k, z * k], m.frame);
  }
  // Preenchimento típico de oficina: utensílios de piso, parede e bancada.
  // Só os volumes grandes recebem colisão; o resto é agrupado por célula no fim.
  // Parede leste: tambores de fluidos com torneira e etiqueta.
  const drumX = wallX - 0.62;
  for (const [z, material] of [[0.5, m.blue], [1.25, m.red], [2.0, m.yellow]]) {
    cylinder('tambor de fluidos', 0.29, 0.86, [drumX, 0.43, z], material);
    cylinder('aro do tambor', 0.305, 0.03, [drumX, 0.56, z], m.frame);
    cylinder('aro do tambor', 0.305, 0.03, [drumX, 0.3, z], m.frame);
    cylinder('tampa do tambor', 0.28, 0.025, [drumX, 0.872, z], m.dark);
    cylinder('torneira do tambor', 0.03, 0.12, [drumX - 0.33, 0.58, z], m.metal, 'x');
    box('etiqueta do tambor', [0.02, 0.14, 0.14], [drumX - 0.29, 0.7, z], m.paper);
  }
  collision.addBox(drumX, 1.25, 0.7, 2.2, 'tambores de fluidos');
  // Carretel de ar preso por suportes, com a mangueira pendurada até o bico.
  for (const dz of [-0.28, 0.28]) beam('suporte do carretel', [wallX - 0.02, 2.7, 1.25 + dz], [wallX - 0.19, 2.7, 1.25 + dz], 0.035, m.frame);
  cylinder('carretel de ar comprimido', 0.26, 0.3, [wallX - 0.38, 2.7, 1.25], m.dark, 'x');
  cylinder('flange do carretel', 0.3, 0.03, [wallX - 0.21, 2.7, 1.25], m.frame, 'x');
  cylinder('flange do carretel', 0.3, 0.03, [wallX - 0.55, 2.7, 1.25], m.frame, 'x');
  pipe('mangueira de ar', [[wallX - 0.4, 2.42, 1.25], [wallX - 0.46, 1.78, 1.19], [wallX - 0.4, 1.6, 1.15]], 0.018, m.dark);
  box('bico da mangueira de ar', [0.05, 0.09, 0.05], [wallX - 0.4, 1.54, 1.15], m.metal);
  // Rack de pneus com travessas diagonais e duas prateleiras ocupadas.
  const rackZ = 6.35;
  for (const x of [wallX - 0.5, wallX - 1.15]) for (const z of [rackZ - 1.35, rackZ - 0.45, rackZ + 0.45, rackZ + 1.35]) repeat([0.06, 1.75, 0.06], [x, 0.88, z], m.yellow);
  for (const y of [0.35, 0.95, 1.55]) box('prateleira de pneus', [0.85, 0.05, 3.0], [wallX - 0.82, y, rackZ], m.sill);
  for (const x of [wallX - 0.5, wallX - 1.15]) for (const side of [-1, 1]) beam('reforço do rack', [x, 0.1, rackZ + side * 1.35], [x, 0.9, rackZ + side * 0.45], 0.028, m.yellow);
  for (const z of [rackZ - 0.95, rackZ - 0.3, rackZ + 0.35, rackZ + 1.0]) {
    cylinder('pneu em estoque', 0.33, 0.22, [wallX - 0.82, 0.485, z], m.rubber);
    cylinder('aro do pneu', 0.13, 0.235, [wallX - 0.82, 0.485, z], m.metal);
  }
  for (const z of [rackZ - 0.6, rackZ + 0.75]) {
    cylinder('pneu em estoque', 0.33, 0.22, [wallX - 0.82, 1.085, z], m.rubber);
    cylinder('aro do pneu', 0.13, 0.235, [wallX - 0.82, 1.085, z], m.metal);
  }
  cylinder('pneu em estoque', 0.33, 0.22, [wallX - 0.82, 1.685, rackZ + 0.1], m.rubber);
  cylinder('aro do pneu', 0.13, 0.235, [wallX - 0.82, 1.685, rackZ + 0.1], m.metal);
  cylinder('pneu em estoque', 0.33, 0.22, [wallX - 0.65, 0.34, rackZ - 1.62], m.rubber, 'z');
  cylinder('aro do pneu', 0.13, 0.235, [wallX - 0.65, 0.34, rackZ - 1.62], m.metal, 'z');
  collision.addBox(wallX - 0.82, rackZ, 1.0, 3.0, 'rack de pneus');
  // Balde e mop afastados do pilar, com o cabo encostado na parede.
  cylinder('balde da oficina', 0.19, 0.38, [wallX - 0.42, 0.19, 3.15], m.yellow);
  cylinder('aro do balde', 0.2, 0.03, [wallX - 0.42, 0.37, 3.15], m.dark);
  beam('cabo do mop', [wallX - 0.04, 1.62, 3.4], [wallX - 0.46, 0.09, 3.62], 0.03, m.dark);
  box('cerdas do mop', [0.34, 0.1, 0.16], [wallX - 0.5, 0.05, 3.66], m.sill, false, [0, 0.55, 0]);
  collision.addBox(wallX - 0.48, 3.3, 0.6, 0.95, 'balde e mop');
  // Painel de ferramentas na parede leste, com prateleira e aerossóis.
  box('painel de ferramentas da parede', [0.05, 0.95, 1.5], [wallX - 0.025, 1.75, -15.55], m.cream);
  for (let i = 0; i < 5; i++) box('ferramenta pendurada', [0.02, 0.3, 0.035], [wallX - 0.065, 1.85, -16.15 + i * 0.3], i % 2 ? m.metal : m.dark);
  box('prateleira do painel', [0.16, 0.03, 1.4], [wallX - 0.1, 1.32, -15.55], m.frame);
  for (let i = 0; i < 3; i++) cylinder('aerosol da prateleira', 0.03, 0.14, [wallX - 0.1, 1.405, -15.95 + i * 0.25], i === 1 ? m.red : m.blue);
  // Canto noroeste: compressor de ar e palete de peças junto à fileira de motores.
  cylinder('tanque do compressor', 0.4, 1.25, [-4.4, 0.65, -20.9], m.blue, 'x');
  for (const x of [-4.95, -3.85]) for (const z of [-21.15, -20.65]) repeat([0.06, 0.28, 0.06], [x, 0.14, z], m.dark);
  box('berço da bomba do compressor', [0.62, 0.05, 0.44], [-4.3, 1.035, -20.9], m.dark);
  box('motor do compressor', [0.42, 0.26, 0.32], [-4.05, 1.2, -20.95], m.dark);
  box('cabeçote do compressor', [0.3, 0.2, 0.28], [-4.55, 1.17, -20.85], m.metal);
  cylinder('volante do compressor', 0.15, 0.04, [-4.78, 1.2, -20.9], m.metal, 'z');
  cylinder('polia do compressor', 0.08, 0.04, [-4.02, 1.12, -20.72], m.metal, 'z');
  box('manifold do compressor', [0.18, 0.06, 0.1], [-4.12, 1.36, -20.78], m.frame);
  cylinder('manômetro do compressor', 0.05, 0.03, [-4.05, 1.34, -20.71], m.paper, 'z');
  pipe('mangueira do compressor', [[-4.12, 1.03, -20.6], [-4.1, 0.5, -20.45], [-3.85, 0.08, -20.2]], 0.025, m.dark);
  collision.addBox(-4.4, -20.8, 1.6, 0.95, 'compressor de ar');
  box('palete de peças', [1.15, 0.09, 0.9], [-2.4, 0.045, -19.55], m.cream);
  for (const dx of [-0.45, 0, 0.45]) box('tábua do palete', [0.16, 0.05, 0.9], [-2.4 + dx, 0.115, -19.55], m.sill);
  box('caixa de peças', [0.72, 0.46, 0.56], [-2.45, 0.37, -19.55], m.blue);
  box('tampa da caixa de peças', [0.74, 0.06, 0.58], [-2.45, 0.63, -19.55], m.frame);
  for (const dz of [-0.18, 0.18]) box('cinta da caixa de peças', [0.75, 0.04, 0.03], [-2.45, 0.5, -19.55 + dz], m.dark);
  box('etiqueta da caixa de peças', [0.16, 0.12, 0.012], [-2.45, 0.4, -19.26], m.paper);
  collision.addBox(-2.42, -19.55, 1.2, 0.95, 'peças em palete');
  // Lavadora de peças entre o compressor e o corredor oeste.
  box('lavadora de peças', [0.95, 0.8, 0.6], [-6.6, 0.5, -17.6], m.green);
  box('cuba da lavadora', [0.8, 0.1, 0.5], [-6.6, 0.93, -17.6], m.dark);
  box('tampa da lavadora', [0.86, 0.035, 0.54], [-6.6, 1.0, -17.6], m.frame);
  cylinder('botão da lavadora', 0.03, 0.02, [-6.6, 0.7, -17.29], m.red, 'z');
  box('pedal da lavadora', [0.2, 0.03, 0.12], [-6.5, 0.09, -17.24], m.dark);
  for (const dx of [-0.36, 0.36]) for (const dz of [-0.22, 0.22]) caster(-6.6 + dx, -17.6 + dz);
  collision.addBox(-6.6, -17.6, 1.05, 0.7, 'lavadora de peças');
  // Girafa de motor no corredor oeste, entre o laboratório e os carros cobertos.
  const hx = -11.4, hz = -10.8;
  for (const side of [-1, 1]) {
    beam('perna da girafa', [hx - 0.5, 0.14, hz + side * 0.5], [hx + 0.75, 0.14, hz + side * 0.5], 0.07, m.red);
    cylinder('roda da girafa', 0.09, 0.05, [hx + 0.7, 0.09, hz + side * 0.5], m.rubber, 'z');
    caster(hx - 0.44, hz + side * 0.5);
  }
  box('travessa da girafa', [0.5, 0.08, 1.1], [hx - 0.45, 0.14, hz], m.red);
  cylinder('mastro da girafa', 0.07, 1.7, [hx - 0.35, 0.95, hz], m.red);
  beam('lança da girafa', [hx - 0.35, 1.75, hz], [hx + 0.95, 1.5, hz], 0.09, m.red);
  beam('cilindro da girafa', [hx + 0.05, 0.35, hz], [hx + 0.3, 1.45, hz], 0.06, m.metal);
  pipe('corrente do guincho', [[hx + 0.9, 1.47, hz], [hx + 0.9, 0.72, hz]], 0.015, m.dark);
  box('gancho da girafa', [0.1, 0.14, 0.06], [hx + 0.9, 0.66, hz], m.metal);
  collision.addBox(hx + 0.1, hz, 2.1, 1.3, 'girafa de motor');
  // Carrinhos, macacos e cavaletes nos postos de elevação e junto das bancadas.
  function toolCart(x, z, w, h, d) {
    box('carrinho de ferramentas', [w, h, d], [x, h / 2 + 0.08, z], m.red);
    box('tampo do carrinho', [w + 0.06, 0.04, d + 0.06], [x, h + 0.1, z], m.dark);
    for (let i = 0; i < 4; i++) {
      box('gaveta do carrinho', [w - 0.1, 0.16, 0.02], [x, 0.24 + i * 0.19, z + d / 2 + 0.01], m.metal);
      box('puxador da gaveta', [w * 0.5, 0.02, 0.02], [x, 0.29 + i * 0.19, z + d / 2 + 0.03], m.dark);
    }
    for (const dx of [-w / 2 + 0.12, w / 2 - 0.12]) beam('haste do carrinho', [x + dx, h + 0.1, z - d / 2 + 0.05], [x + dx, h + 0.5, z - d / 2 + 0.05], 0.022, m.frame);
    beam('pega do carrinho', [x - w / 2 + 0.12, h + 0.5, z - d / 2 + 0.05], [x + w / 2 - 0.12, h + 0.5, z - d / 2 + 0.05], 0.022, m.red);
    for (const dx of [-w / 2 + 0.1, w / 2 - 0.1]) for (const dz of [-d / 2 + 0.1, d / 2 - 0.1]) caster(x + dx, z + dz);
    collision.addBox(x, z, w, d, 'carrinho de ferramentas');
  }
  toolCart(8.9, 19.2, 0.75, 0.85, 0.48);
  toolCart(9.0, -18.7, 0.8, 0.95, 0.5);
  box('corpo do macaco', [0.62, 0.12, 0.3], [6.3, 0.11, 17.3], m.dark);
  beam('braço do macaco', [6.1, 0.17, 17.3], [6.6, 0.27, 17.3], 0.05, m.red);
  box('selim do macaco', [0.12, 0.05, 0.16], [6.62, 0.3, 17.3], m.metal);
  cylinder('cilindro do macaco', 0.05, 0.16, [6.04, 0.25, 17.3], m.red);
  beam('alavanca do macaco', [6.04, 0.33, 17.3], [5.7, 1.0, 17.3], 0.035, m.dark);
  cylinder('válvula do macaco', 0.03, 0.05, [6.05, 0.18, 17.47], m.red);
  for (const dz of [-0.16, 0.16]) cylinder('roda do macaco', 0.07, 0.05, [6.08, 0.07, 17.3 + dz], m.rubber, 'z');
  for (const dz of [-0.13, 0.13]) cylinder('roda dianteira do macaco', 0.05, 0.04, [6.56, 0.05, 17.3 + dz], m.dark, 'z');
  collision.addBox(6.3, 17.3, 0.7, 0.4, 'macaco hidráulico');
  for (const x of [7.3, 8.1]) {
    box('base do cavalete', [0.3, 0.03, 0.3], [x, 0.02, 20.5], m.red);
    for (const [dx, dz] of [[-0.11, -0.11], [0.11, -0.11], [0.11, 0.11]]) beam('perna do cavalete', [x + dx * 0.6, 0.03, 20.5 + dz * 0.6], [x, 0.42, 20.5], 0.03, m.red);
    box('coluna do cavalete', [0.07, 0.46, 0.07], [x, 0.65, 20.5], m.red);
    box('berço do cavalete', [0.14, 0.05, 0.03], [x, 0.9, 20.5 + 0.04], m.dark);
    box('apoio do cavalete', [0.05, 0.06, 0.1], [x, 0.9, 20.5], m.red);
    collision.addBox(x, 20.5, 0.4, 0.4, 'cavalete');
  }
  // Bandeja de dreno com pernas apoiadas nos rodízios e bomba sobre a borda.
  box('bandeja de dreno de óleo', [0.78, 0.2, 0.5], [2.0, 0.26, 17.6], m.dark);
  box('borda da bandeja de dreno', [0.82, 0.04, 0.54], [2.0, 0.38, 17.6], m.red);
  box('bomba da bandeja de dreno', [0.18, 0.22, 0.18], [1.76, 0.51, 17.6], m.metal);
  cylinder('manivela da bomba', 0.02, 0.16, [1.76, 0.7, 17.6], m.dark);
  pipe('mangueira da bandeja', [[1.76, 0.4, 17.72], [1.62, 0.12, 17.85]], 0.015, m.dark);
  for (const dx of [-0.3, 0.3]) for (const dz of [-0.16, 0.16]) {
    caster(2.0 + dx, 17.6 + dz);
    repeat([0.04, 0.16, 0.04], [2.0 + dx, 0.13, 17.6 + dz], m.dark);
  }
  collision.addBox(2.0, 17.6, 0.85, 0.55, 'bandeja de dreno de óleo');
  box('prancha de mecânico', [1.05, 0.06, 0.45], [2.6, 0.18, -10.9], m.dark);
  box('almofada da prancha', [0.4, 0.05, 0.4], [2.85, 0.235, -10.9], m.red);
  for (const dx of [-0.42, 0.42]) for (const dz of [-0.16, 0.16]) caster(2.6 + dx, -10.9 + dz);
  // Banco giratório de mecânico junto da bancada central.
  cylinder('assento do banquinho', 0.2, 0.06, [6.5, 0.5, -13.3], m.dark);
  cylinder('coluna do banquinho', 0.04, 0.4, [6.5, 0.3, -13.3], m.metal);
  for (let i = 0; i < 5; i++) {
    const angle = i / 5 * Math.PI * 2;
    beam('haste do banquinho', [6.5, 0.09, -13.3], [6.5 + Math.cos(angle) * 0.24, 0.07, -13.3 + Math.sin(angle) * 0.24], 0.025, m.metal);
    cylinder('roda do banquinho', 0.035, 0.02, [6.5 + Math.cos(angle) * 0.24, 0.05, -13.3 + Math.sin(angle) * 0.24], m.rubber);
  }
  // Pilha de pneus solta e refletor portátil completam o vão central.
  for (let i = 0; i < 3; i++) {
    cylinder('pneu empilhado', 0.34, 0.2, [12.9, 0.11 + i * 0.21, 9.6], m.rubber);
    cylinder('aro do pneu empilhado', 0.13, 0.215, [12.9, 0.11 + i * 0.21, 9.6], m.metal);
  }
  collision.addBox(12.9, 9.6, 0.75, 0.75, 'pilha de pneus');
  for (const angle of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) beam('perna do refletor', [11.9 + Math.cos(angle) * 0.42, 0.05, 18.4 + Math.sin(angle) * 0.42], [11.9, 1.2, 18.4], 0.03, m.metal);
  cylinder('mastro do refletor', 0.03, 0.8, [11.9, 1.55, 18.4], m.metal);
  box('refletor portátil', [0.34, 0.24, 0.14], [11.9, 1.95, 18.4], m.dark, false, [0, Math.PI + 0.6, 0]);
  box('lente do refletor', [0.28, 0.18, 0.02], [11.86, 1.95, 18.33], m.yellow, false, [0, Math.PI + 0.6, 0]);
  collision.addBox(11.9, 18.4, 0.7, 0.7, 'refletor portátil');
  // Balanceadora de rodas ao lado do rack de pneus.
  box('base da balanceadora', [0.6, 0.08, 0.5], [12.85, 0.04, 8.4], m.dark);
  box('coluna da balanceadora', [0.2, 0.95, 0.34], [12.85, 0.55, 8.4], m.blue);
  cylinder('eixo da balanceadora', 0.045, 0.34, [12.62, 0.78, 8.4], m.metal, 'x');
  cylinder('roda na balanceadora', 0.3, 0.16, [12.4, 0.78, 8.4], m.rubber, 'x');
  cylinder('aro da roda na balanceadora', 0.12, 0.17, [12.4, 0.78, 8.4], m.metal, 'x');
  cylinder('cubo da balanceadora', 0.1, 0.24, [12.4, 0.78, 8.4], m.metal, 'x');
  box('painel da balanceadora', [0.08, 0.26, 0.28], [12.99, 1.02, 8.4], m.frame, false, [0, 0, -0.15]);
  for (let i = 0; i < 3; i++) box('botão da balanceadora', [0.02, 0.035, 0.05], [13.04, 0.96 + i * 0.07, 8.4], i === 0 ? m.green : m.red);
  collision.addBox(12.85, 8.4, 0.85, 0.6, 'balanceadora de rodas');
  // Carrinho de solda com cilindro de gás no canto sudeste.
  box('plataforma do carrinho de solda', [0.52, 0.05, 0.72], [13.6, 0.16, 16.9], m.frame);
  box('máquina de solda', [0.36, 0.3, 0.26], [13.6, 0.335, 16.78], m.red);
  box('painel da máquina de solda', [0.3, 0.14, 0.02], [13.6, 0.35, 16.64], m.dark);
  cylinder('cilindro de gás', 0.12, 1.05, [13.72, 0.71, 17.12], m.green);
  cylinder('registro do cilindro', 0.04, 0.1, [13.72, 1.285, 17.12], m.metal);
  box('alça do carrinho de solda', [0.03, 0.7, 0.03], [13.36, 0.53, 16.62], m.frame);
  beam('pega do carrinho de solda', [13.36, 0.88, 16.55], [13.36, 0.88, 16.85], 0.025, m.red);
  beam('cabo de solda', [13.62, 0.42, 16.66], [13.78, 0.12, 16.5], 0.018, m.dark);
  for (const dx of [-0.2, 0.2]) for (const dz of [-0.24, 0.24]) caster(13.6 + dx, 16.9 + dz);
  collision.addBox(13.62, 16.95, 0.65, 0.75, 'carrinho de solda');
  // Furadeira de coluna encostada na parede oeste.
  box('base da furadeira de coluna', [0.44, 0.06, 0.36], [-13.6, 0.03, 11.8], m.dark);
  cylinder('coluna da furadeira', 0.05, 1.5, [-13.6, 0.81, 11.65], m.metal);
  box('mesa da furadeira', [0.42, 0.05, 0.32], [-13.6, 0.95, 11.7], m.dark);
  box('cabeçote da furadeira', [0.26, 0.3, 0.32], [-13.6, 1.62, 11.68], m.green);
  cylinder('mandril da furadeira', 0.028, 0.14, [-13.6, 1.42, 11.72], m.metal);
  box('motor da furadeira', [0.16, 0.14, 0.22], [-13.6, 1.7, 11.92], m.dark);
  beam('alavanca da furadeira', [-13.45, 1.58, 11.6], [-13.33, 1.46, 11.48], 0.018, m.red);
  collision.addBox(-13.6, 11.75, 0.6, 0.55, 'furadeira de coluna');
  // Estante de óleos na parede oeste, entre os carros cobertos e a furadeira.
  for (const y of [1.35, 1.85]) {
    box('prateleira de óleos', [0.32, 0.03, 1.1], [-14.73, y, 10.55], m.sill);
    for (const z of [10.1, 11.0]) beam('mão-francesa da prateleira', [-14.87, y - 0.28, z], [-14.62, y - 0.02, z], 0.022, m.frame);
  }
  for (let i = 0; i < 4; i++) cylinder('frasco de óleo', 0.05, 0.2, [-14.72, 1.47, 10.15 + i * 0.26], i % 2 ? m.blue : m.yellow);
  for (let i = 0; i < 3; i++) cylinder('frasco de óleo', 0.05, 0.2, [-14.72, 1.97, 10.3 + i * 0.26], i % 2 ? m.yellow : m.blue);
  // Bancada central: morsa com base e manivela, caixa de ferramentas e painel.
  box('base da morsa', [0.3, 0.04, 0.24], [6.15, 0.975, -15.0], m.metal);
  box('corpo da morsa', [0.24, 0.18, 0.2], [6.15, 1.08, -15.0], m.blue);
  box('mandíbula fixa da morsa', [0.3, 0.1, 0.05], [6.15, 1.2, -15.1], m.metal);
  box('mandíbula móvel da morsa', [0.24, 0.1, 0.05], [6.15, 1.2, -14.94], m.metal);
  cylinder('fuso da morsa', 0.022, 0.16, [6.15, 1.08, -14.84], m.metal, 'z');
  beam('manivela da morsa', [6.07, 1.08, -14.76], [6.23, 1.08, -14.76], 0.018, m.dark);
  box('caixa de ferramentas da bancada', [0.42, 0.24, 0.24], [8.1, 1.08, -15.5], m.red);
  box('tampo da caixa de ferramentas', [0.44, 0.04, 0.26], [8.1, 1.22, -15.5], m.dark);
  box('fecho da caixa de ferramentas', [0.06, 0.05, 0.02], [8.1, 1.14, -15.37], m.metal);
  for (const x of [6.1, 8.3]) repeat([0.05, 2.28, 0.05], [x, 1.14, -16.0], m.frame);
  box('painel de ferramentas da bancada', [2.4, 1.0, 0.04], [7.2, 1.75, -16.03], m.cream);
  for (let i = 0; i < 6; i++) box('ferramenta pendurada', [0.03, 0.26, 0.02], [6.3 + i * 0.32, 1.8, -16.0], i % 2 ? m.metal : m.yellow);
  box('bandeja do painel', [2.3, 0.03, 0.08], [7.2, 1.28, -15.96], m.frame);
  // Esmerilhadeira de bancada sobre a bancada da parede leste.
  box('base da esmerilhadeira', [0.2, 0.04, 0.16], [11.05, 0.975, -16.55], m.dark);
  cylinder('corpo da esmerilhadeira', 0.085, 0.34, [11.05, 1.08, -16.55], m.green, 'x');
  for (const dx of [-0.185, 0.185]) {
    cylinder('rebolo da esmerilhadeira', 0.09, 0.035, [11.05 + dx, 1.08, -16.55], m.sill, 'x');
    box('protetor do rebolo', [0.02, 0.13, 0.17], [11.05 + dx * 1.02, 1.12, -16.55], m.frame);
  }
  // Quadro de ordens de serviço encostado na parede norte.
  box('moldura do quadro de serviços', [1.8, 1.0, 0.06], [6.9, 2.05, wallZ + 0.03], m.frame);
  box('quadro de ordens de serviço', [1.68, 0.86, 0.02], [6.9, 2.05, wallZ + 0.075], m.paper);
  for (let i = 0; i < 5; i++) repeat([1.2, 0.012, 0.005], [6.9, 2.3 - i * 0.12, wallZ + 0.088], m.dark);
  // Extintor com suporte, manômetro e mangueira junto ao portão.
  cylinder('extintor de incêndio', 0.08, 0.5, [-14.3, 1.15, 22.28], m.red);
  cylinder('pescoço do extintor', 0.035, 0.08, [-14.3, 1.44, 22.28], m.dark);
  box('manômetro do extintor', [0.06, 0.05, 0.03], [-14.3, 1.47, 22.24], m.paper);
  box('suporte do extintor', [0.2, 0.06, 0.1], [-14.3, 1.4, 22.33], m.frame);
  pipe('mangueira do extintor', [[-14.24, 1.36, 22.27], [-14.13, 1.05, 22.2]], 0.012, m.dark);
  // Lixeira entre o laboratório e os elevadores.
  cylinder('lixeira da oficina', 0.2, 0.6, [-1.4, 0.3, 12.6], m.metal);
  cylinder('borda da lixeira', 0.21, 0.04, [-1.4, 0.62, 12.6], m.dark);
  cylinder('saco da lixeira', 0.19, 0.12, [-1.4, 0.65, 12.6], m.dark);
  collision.addBox(-1.4, 12.6, 0.5, 0.5, 'lixeira da oficina');
  // Relógio de parede sobre o portão e cartazes de segurança na parede oeste.
  cylinder('relógio da oficina', 0.24, 0.05, [2.2, 4.6, 22.365], m.dark, 'z');
  cylinder('mostrador do relógio', 0.2, 0.06, [2.2, 4.6, 22.36], m.paper, 'z');
  box('ponteiro do relógio', [0.02, 0.14, 0.01], [2.2, 4.66, 22.325], m.dark);
  box('ponteiro do relógio', [0.11, 0.02, 0.01], [2.25, 4.6, 22.325], m.dark);
  for (const z of [6.3, 7.1]) {
    box('moldura de cartaz', [0.03, 0.65, 0.5], [-14.87, 2.35, z], m.frame);
    box('cartaz de segurança', [0.012, 0.59, 0.44], [-14.855, 2.35, z], m.paper);
    box('faixa do cartaz', [0.014, 0.12, 0.44], [-14.854, 2.56, z], z < 7 ? m.red : m.yellow);
  }
  return lifts;
}

export function coveredCar(length, material, wheelMaterial) {
  // Superfície tridimensional com silhueta e dobras, sem fotografia aplicada num plano.
  const g = new THREE.Group(), rows = 38, cols = 26, positions = [], indices = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, z = (t - 0.5) * length;
    const roof = 0.78 + 0.82 * Math.exp(-Math.pow((t - 0.51) / 0.25, 4));
    const width = 0.85 + 0.1 * Math.sin(Math.PI * t);
    for (let j = 0; j <= cols; j++) {
      const a = j / cols * Math.PI;
      const fold = Math.sin(i * 1.8 + j * 1.4) * 0.014 + Math.cos(j * 2.2) * 0.01;
      positions.push(Math.cos(a) * (width + fold), 0.09 + (roof - 0.09) * Math.pow(Math.sin(a), 0.42) + fold, z);
      if (i < rows && j < cols) { const k = i * (cols + 1) + j; indices.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1); }
    }
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setIndex(indices); geometry.computeVertexNormals();
  const cloth = new THREE.Mesh(geometry, material); cloth.name = 'capa de veículo — volume aproximado'; cloth.castShadow = cloth.receiveShadow = true; g.add(cloth);
  for (const side of [-1, 1]) {
    const shape = new THREE.Shape(); shape.moveTo(-0.84, 0.08); shape.quadraticCurveTo(-0.8, 0.8, 0, 0.79); shape.quadraticCurveTo(0.8, 0.8, 0.84, 0.08); shape.closePath();
    const end = new THREE.Mesh(new THREE.ShapeGeometry(shape), material); end.position.z = side * length / 2; if (side < 0) end.rotation.y = Math.PI; end.castShadow = true; g.add(end);
  }
  const tireGeometry = new THREE.CylinderGeometry(0.31, 0.31, 0.16, 20);
  for (const side of [-1, 1]) for (const z of [-length * 0.3, length * 0.3]) {
    const wheel = new THREE.Mesh(tireGeometry, wheelMaterial); wheel.rotation.z = Math.PI / 2; wheel.position.set(side * 0.84, 0.31, z); wheel.castShadow = true; g.add(wheel);
    wheel.userData.inspectionPart = 'tire';
  }
  return g;
}
