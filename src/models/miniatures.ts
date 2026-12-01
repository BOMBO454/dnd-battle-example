import {
  BoxGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial,
  Shape, SphereGeometry, Vector3,
} from 'three';
import { baseRadius, center, footprint, footprintCenter } from '../board.ts';

const resin = new MeshStandardMaterial({ color: '#b3b0a7', roughness: 0.83 });
const accent = new MeshStandardMaterial({ color: '#8a8882', roughness: 0.78 });
const pedestal = new MeshStandardMaterial({ color: '#444947', roughness: 0.83 });
const trim = new MeshStandardMaterial({ color: '#a9aaa0', roughness: 0.73 });
const iron = new MeshStandardMaterial({ color: '#777a75', roughness: 0.91 });

type Joint = [number, number, number];

function sphere(parent: Group, position: Joint, scale: Joint, material = resin) {
  const mesh = new Mesh(new SphereGeometry(1, 16, 10), material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}

function box(parent: Group, position: Joint, size: Joint, material = accent) {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function limb(parent: Group, from: Joint, to: Joint, start: number, end: number, material = resin) {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const delta = b.clone().sub(a);
  const mesh = new Mesh(new CylinderGeometry(end, start, delta.length(), 12), material);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), delta.normalize());
  parent.add(mesh);
}

function cone(parent: Group, position: Joint, radius: number, height: number, material = accent) {
  const mesh = new Mesh(new ConeGeometry(radius, height, 12), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

export function unitBase() {
  const group = new Group();
  limb(group, [0, 0.005, 0], [0, 0.094, 0], baseRadius, 0.43, pedestal);
  limb(group, [0, 0.088, 0], [0, 0.124, 0], 0.44, 0.408, trim);
  group.children.at(-1)!.name = 'team';
  limb(group, [0, 0.12, 0], [0, 0.137, 0], 0.397, 0.39, pedestal);
  // The notch points forward (+Z) even on near-symmetrical silhouettes.
  box(group, [0, 0.13, 0.371], [0.105, 0.025, 0.044], trim);
  return group;
}
const miniature = () => new Group();

function boots(group: Group, width = 0.13, hip = 0.6) {
  for (const sign of [-1, 1]) {
    const x = width * sign;
    limb(group, [x, 0.23, sign * 0.06], [x * 0.65, hip, 0], width * 0.54, width * 0.67, accent);
    sphere(group, [x, 0.2, 0.055 + sign * 0.06], [width * 0.62, 0.06, 0.122], accent);
  }
}

export function warrior() {
  const group = miniature();
  boots(group);
  sphere(group, [0, 0.73, 0], [0.224, 0.24, 0.137]);
  sphere(group, [0, 1.073, 0.025], [0.148, 0.168, 0.128], accent);
  box(group, [0, 1.047, 0.153], [0.213, 0.046, 0.037], pedestal);
  for (const sign of [-1, 1]) {
    sphere(group, [sign * 0.224, 0.856, 0], [0.117, 0.088, 0.116]);
    limb(group, [sign * 0.21, 0.83, 0], [sign * 0.3, 0.62, 0.16], 0.066, 0.05, accent);
  }
  const shield = new Mesh(new CylinderGeometry(0.23, 0.23, 0.064, 8), accent);
  shield.rotation.x = Math.PI / 2;
  shield.position.set(-0.253, 0.66, 0.22);
  group.add(shield);
  sphere(group, [-0.253, 0.66, 0.262], [0.078, 0.078, 0.043]);
  const sword = box(group, [0.32, 0.85, 0.165], [0.059, 0.37, 0.03], resin);
  sword.rotation.z = -0.22;
  box(group, [0.287, 0.676, 0.165], [0.15, 0.035, 0.041], resin);
  return group;
}

export function mage() {
  const group = miniature();
  limb(group, [0, 0.14, 0], [0, 0.8, 0], 0.28, 0.127, accent);
  sphere(group, [0, 0.82, 0], [0.19, 0.21, 0.135]);
  sphere(group, [0, 1.066, 0.027], [0.118, 0.138, 0.11]);
  limb(group, [0, 1.165, 0], [0, 1.21, 0], 0.237, 0.22, accent);
  cone(group, [-0.018, 1.34, 0], 0.165, 0.31).rotation.z = 0.16;
  limb(group, [-0.13, 0.86, 0], [-0.22, 0.68, 0.106], 0.09, 0.076);
  limb(group, [0.137, 0.88, 0], [0.305, 0.79, 0.047], 0.084, 0.052);
  limb(group, [0.29, 0.14, 0.055], [0.36, 1.29, 0.045], 0.035, 0.027, accent);
  sphere(group, [0.36, 1.28, 0.045], [0.066, 0.073, 0.066]);
  return group;
}

export function ranger() {
  const group = miniature();
  boots(group, 0.12, 0.56);
  sphere(group, [0, 0.69, -0.06], [0.2, 0.26, 0.147], accent);
  sphere(group, [0, 1.003, -0.025], [0.148, 0.175, 0.139], accent);
  sphere(group, [0, 0.998, 0.072], [0.092, 0.104, 0.062]);
  limb(group, [-0.121, 0.804, -0.14], [0.194, 1.13, -0.19], 0.078, 0.071);
  limb(group, [-0.13, 0.79, 0.01], [-0.314, 0.74, 0.19], 0.074, 0.048);
  limb(group, [0.152, 0.807, 0.01], [-0.008, 0.82, 0.21], 0.072, 0.045);
  const arc: Joint[] = [[-0.27, 0.405, 0.2], [-0.36, 0.55, 0.2], [-0.385, 0.74, 0.2],
    [-0.37, 0.94, 0.2], [-0.28, 1.085, 0.2]];
  arc.slice(1).forEach((point, index) => limb(group, arc[index], point, 0.024, 0.024, accent));
  limb(group, arc[0], arc[4], 0.009, 0.009);
  return group;
}

export function goblin() {
  const group = miniature();
  boots(group, 0.123, 0.43);
  sphere(group, [0, 0.554, 0.008], [0.191, 0.194, 0.124], accent);
  sphere(group, [0, 0.838, 0.04], [0.158, 0.126, 0.114]);
  sphere(group, [0, 0.817, 0.14], [0.073, 0.048, 0.069]);
  for (const sign of [-1, 1]) {
    const ear = cone(group, [sign * 0.181, 0.877, 0.025], 0.061, 0.2, resin);
    ear.rotation.z = sign * -1.11;
    limb(group, [sign * 0.135, 0.632, 0], [sign * 0.244, 0.441, 0.11], 0.059, 0.044);
  }
  box(group, [0.252, 0.48, 0.136], [0.036, 0.25, 0.039]).rotation.z = -0.79;
  return group;
}

export function ogre() {
  const group = miniature();
  boots(group, 0.184, 0.74);
  sphere(group, [0, 0.989, 0], [0.318, 0.338, 0.217], accent);
  sphere(group, [0, 1.383, 0.043], [0.172, 0.185, 0.149]);
  sphere(group, [0, 1.328, 0.148], [0.132, 0.086, 0.087]);
  for (const sign of [-1, 1]) {
    sphere(group, [sign * 0.294, 1.109, 0.013], [0.124, 0.144, 0.138]);
    limb(group, [sign * 0.288, 1.102, 0], [sign * 0.374, 0.683, 0.108], 0.124, 0.094);
  }
  limb(group, [0.376, 0.603, 0.057], [0.42, 1.127, 0.215], 0.047, 0.071, accent);
  sphere(group, [0.422, 1.103, 0.212], [0.095, 0.167, 0.096], accent);
  return group;
}

export function largeBase() {
  const group = new Group();
  const origin = { q: 0, r: 0 };
  const movement = { triangle: 0 };
  const middle = footprintCenter(origin, movement);
  const pads = footprint(origin, movement).map(center).map(({ x, z }) => [x - middle.x, z - middle.z] as const);
  const base = new Shape();
  pads.forEach(([x, z], index) => index ? base.lineTo(x, -z) : base.moveTo(x, -z));
  base.closePath();
  const bridge = new Mesh(new ExtrudeGeometry(base, { depth: 0.1, bevelEnabled: false }), pedestal);
  bridge.rotation.x = -Math.PI / 2;
  group.add(bridge);
  for (const [x, z] of pads) {
    limb(group, [x, 0.006, z], [x, 0.121, z], 0.57, 0.52, pedestal);
    limb(group, [x, 0.121, z], [x, 0.15, z], 0.52, 0.49, iron);
    group.children.at(-1)!.name = 'team';
  }
  return group;
}

export function colossus() {
  const group = new Group();
  const figure = ogre();
  figure.position.y = -0.06;
  figure.scale.setScalar(1.48);
  group.add(figure);
  return group;
}

export function winged() {
  const group = ranger();
  const outline = new Shape();
  outline.moveTo(0.055, 0.68);
  outline.quadraticCurveTo(0.27, 1.24, 0.74, 1.43);
  outline.quadraticCurveTo(0.77, 1.13, 0.64, 0.82);
  outline.lineTo(0.58, 0.96);
  outline.lineTo(0.46, 0.64);
  outline.lineTo(0.4, 0.8);
  outline.lineTo(0.28, 0.59);
  outline.closePath();
  const geometry = new ExtrudeGeometry(outline, { depth: 0.03, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 1 });
  for (const side of [-1, 1]) {
    const wing = new Mesh(geometry, resin);
    wing.scale.x = side;
    wing.rotation.y = side * 0.36;
    wing.position.z = -0.07;
    group.add(wing);
  }
  return group;
}
