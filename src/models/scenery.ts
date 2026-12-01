import { BoxGeometry, CylinderGeometry, DodecahedronGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const shades = ['#666c68', '#757a74', '#838780'].map(color =>
  new MeshStandardMaterial({ color, roughness: 0.94 }),
);
const trim = new MeshStandardMaterial({ color: '#a2a39a', roughness: 0.82 });

function block(group: Group, x: number, y: number, z: number, w: number, h: number, d: number, shade: number) {
  const mesh = new Mesh(new BoxGeometry(w, h, d), shades[shade]);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function wall(courses: number) {
  const group = new Group();
  block(group, 0, 0.047, 0, 0.978, 0.094, 0.308, 0);
  for (let row = 0; row < courses; row++) {
    const widths = row % 2 === 0 ? [0.324, 0.324, 0.324] : [0.172, 0.314, 0.314, 0.172];
    let left = -0.486;
    for (const [index, width] of widths.entries()) {
      block(group, left + width / 2, 0.194 + 0.2 * row, 0, width - 0.014, 0.187, 0.258, (row + index) % 3);
      left += width;
    }
  }
  block(group, 0, 0.13 + courses * 0.2, 0, 1, 0.075, 0.32, 2);
  return group;
}

export const lowWall = () => wall(2);
export const highWall = () => wall(4);

export function arch() {
  const group = new Group();
  const rows = 7;
  for (const sign of [-1, 1]) {
    block(group, sign * 0.422, 0.06, 0, 0.162, 0.12, 0.32, 0);
    for (let row = 0; row < rows; row++) {
      block(group, sign * 0.422, 0.217 + row * 0.194, 0, 0.146, 0.183, 0.27, row % 3);
    }
  }
  for (let index = 0; index < 7; index++) {
    const theta = (index + 0.5) * Math.PI / 7;
    const stone = block(group, 0.418 * Math.cos(theta), 0.69 + (rows - 3) * 0.194 + 0.405 * Math.sin(theta),
      0, 0.145, 0.169, 0.283, index % 3);
    stone.rotation.z = theta - Math.PI / 2;
  }
  return group;
}

export function column() {
  const group = new Group();
  block(group, 0, 0.059, 0, 0.72, 0.118, 0.72, 0);
  block(group, 0, 0.161, 0, 0.57, 0.08, 0.57, 2);
  for (let row = 0; row < 5; row++) {
    block(group, 0, 0.292 + row * 0.171, 0, 0.41, 0.159, 0.41, row % 3).rotation.y = row % 2 * 0.038;
  }
  block(group, 0, 1.111, 0, 0.56, 0.108, 0.56, 1);
  block(group, 0, 1.207, 0, 0.67, 0.081, 0.67, 2);
  return group;
}

export function crate() {
  const group = new Group();
  block(group, 0, 0.245, 0, 0.68, 0.48, 0.65, 0);
  for (let index = -2; index <= 2; index++) {
    block(group, index * 0.13, 0.491, 0, 0.12, 0.04, 0.648, index % 2 === 0 ? 1 : 2);
    block(group, index * 0.13, 0.247, 0.324, 0.12, 0.43, 0.037, index % 2 === 0 ? 1 : 2);
  }
  for (const x of [-0.268, 0.268]) block(group, x, 0.25, 0.355, 0.062, 0.48, 0.039, 2);
  block(group, 0, 0.255, 0.357, 0.067, 0.59, 0.04, 2).rotation.z = -0.81;
  return group;
}

export function barrel() {
  const group = new Group();
  const segments = [
    { bottom: 0.25, top: 0.299, start: 0, height: 0.14 },
    { bottom: 0.299, top: 0.299, start: 0.14, height: 0.37 },
    { bottom: 0.299, top: 0.25, start: 0.51, height: 0.14 },
  ];
  for (const { bottom, top, start, height } of segments) {
    const part = new Mesh(new CylinderGeometry(top, bottom, height, 14), shades[1]);
    part.position.y = start + height / 2;
    group.add(part);
  }
  for (const y of [0.14, 0.49]) {
    const hoop = new Mesh(new CylinderGeometry(0.31, 0.31, 0.055, 14), trim);
    hoop.position.y = y;
    group.add(hoop);
  }
  for (const x of [-0.125, 0, 0.125]) {
    block(group, x, 0.65, 0, 0.012, 0.008, x === 0 ? 0.46 : 0.39, 0);
  }
  return group;
}

const bark = new MeshStandardMaterial({ color: '#666571', roughness: 0.96, flatShading: true });
const needles = new MeshStandardMaterial({ color: '#79818e', roughness: 1, flatShading: true });
const leaf = new MeshStandardMaterial({ color: '#9098a4', roughness: 1, flatShading: true });
const rock = new MeshStandardMaterial({ color: '#a4a8b0', roughness: 0.97, flatShading: true });
const heartwood = new MeshStandardMaterial({ color: '#a8a2a4', roughness: 0.93 });

export function pine() {
  const tree = new Group();
  tree.add(new Mesh(new CylinderGeometry(0.083, 0.18, 1.24, 7).translate(0, 0.62, 0), bark));
  const crowns = [[0.86, 1.04, 1.21], [0.73, 1.0, 1.65], [0.55, 0.91, 2.03], [0.37, 0.88, 2.41]];
  const tiers = crowns.map(([radius, height, y], i) => new CylinderGeometry(0.04, radius, height, 7)
    .rotateY(i * 0.14).translate(Math.sin(i * 3) * 0.047, y, 0));
  tree.add(new Mesh(mergeGeometries(tiers), needles));
  return tree;
}

export function logStump() {
  const group = new Group();
  group.add(new Mesh(new CylinderGeometry(0.29, 0.37, 0.47, 9).translate(0, 0.235, 0), bark));
  group.add(new Mesh(new CylinderGeometry(0.24, 0.24, 0.014, 9).translate(0, 0.474, 0), heartwood));
  const roots = Array.from({ length: 5 }, (_, i) => new DodecahedronGeometry(0.19)
    .scale(1.15, 0.45, 0.57).translate(0.33, 0.07, 0).rotateY(i * Math.PI * 0.4));
  group.add(new Mesh(mergeGeometries(roots), bark));
  return group;
}

export function boulder() {
  const group = new Group();
  const stones = [
    new DodecahedronGeometry(0.54).scale(1.1, 0.86, 0.98).rotateY(0.37).translate(-0.15, 0.35, -0.07),
    new DodecahedronGeometry(0.33).scale(1.0, 0.69, 0.88).rotateY(0.21).translate(0.36, 0.2, 0.21),
    new DodecahedronGeometry(0.19).scale(1.0, 0.69, 0.86).translate(0.09, 0.1, 0.47),
  ];
  group.add(new Mesh(mergeGeometries(stones), rock));
  return group;
}

export function bush() {
  const group = new Group();
  const clusters = [
    new DodecahedronGeometry(0.47).scale(1, 0.88, 0.95).rotateY(0.21).translate(-0.15, 0.4, -0.1),
    new DodecahedronGeometry(0.39).scale(1, 0.83, 0.88).rotateY(0.37).translate(0.28, 0.3, 0.16),
    new DodecahedronGeometry(0.28).scale(1, 0.82, 0.92).translate(-0.28, 0.21, 0.27),
  ];
  group.add(new Mesh(mergeGeometries(clusters), leaf));
  return group;
}

export function fence() {
  const group = new Group();
  const boards = [-0.392, 0.392].map(x => new BoxGeometry(0.10, 0.74, 0.13).translate(x, 0.37, 0));
  boards.push(new BoxGeometry(0.98, 0.11, 0.065).rotateZ(-0.04).translate(0, 0.52, 0.051),
    new BoxGeometry(0.98, 0.095, 0.07).rotateZ(0.036).translate(0, 0.29, 0.051));
  group.add(new Mesh(mergeGeometries(boards), bark));
  return group;
}

export function battlement() {
  const group = new Group();
  block(group, 0, 0.10, 0, 0.98, 0.2, 0.29, 0);
  block(group, 0, 0.27, 0, 0.96, 0.14, 0.25, 1);
  for (const x of [-0.36, 0, 0.36]) {
    block(group, x, 0.49, 0, 0.24, 0.32, 0.26, 1);
    block(group, x, 0.676, 0, 0.27, 0.052, 0.30, 2);
  }
  return group;
}

export function gate() {
  const group = new Group();
  for (const side of [-1, 1]) {
    block(group, side * 0.475, 0.94, 0, 0.15, 1.88, 0.35, 1);
    block(group, side * 0.475, 0.068, 0, 0.21, 0.136, 0.42, 0);
    const leaf = new Group();
    leaf.add(new Mesh(new BoxGeometry(0.39, 1.36, 0.065).translate(side * -0.195, 0.73, 0), bark));
    leaf.position.x = side * 0.475;
    leaf.rotation.y = side * Math.PI * 0.49;
    group.add(leaf);
  }
  block(group, 0, 1.94, 0, 1.10, 0.21, 0.36, 2);
  return group;
}

export function stairs() {
  const group = new Group();
  for (let i = 0; i < 6; i++) {
    const height = (i + 1) * 1.175 / 6;
    block(group, -0.72 + i * 0.275, height / 2, 0, 0.282, height, 0.80, i % 2 + 1);
  }
  return group;
}

export function lantern() {
  const group = new Group();
  const metal = new MeshStandardMaterial({ color: '#33343d', metalness: 0.62, roughness: 0.44 });
  const glass = new MeshStandardMaterial({ color: '#ffcb75', emissive: '#ff9b37', emissiveIntensity: 1.65, roughness: 0.22 });
  group.add(new Mesh(new CylinderGeometry(0.19, 0.24, 0.18, 8).translate(0, 0.09, 0), metal));
  group.add(new Mesh(new CylinderGeometry(0.055, 0.087, 1.22, 8).translate(0, 0.77, 0), bark));
  group.add(new Mesh(new CylinderGeometry(0.126, 0.145, 0.29, 6).translate(0, 1.53, 0), glass));
  group.add(new Mesh(new CylinderGeometry(0.18, 0.16, 0.07, 6).translate(0, 1.35, 0), metal));
  group.add(new Mesh(new CylinderGeometry(0.055, 0.195, 0.13, 6).translate(0, 1.74, 0), metal));
  for (let side = 0; side < 6; side++) {
    const angle = side * Math.PI / 3;
    group.add(new Mesh(new BoxGeometry(0.028, 0.32, 0.028)
      .translate(Math.sin(angle) * 0.135, 1.53, Math.cos(angle) * 0.135), metal));
  }
  return group;
}
