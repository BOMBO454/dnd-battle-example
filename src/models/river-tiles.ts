import { ArcCurve, BufferGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide, Float32BufferAttribute, Group,
  Mesh, MeshPhysicalMaterial, MeshStandardMaterial, QuadraticBezierCurve, ShapeUtils, Vector2 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const apothem = Math.sqrt(3) / 2;
const angleStep = Math.PI / 3;
const waterY = -0.15;
const baseY = -0.36;
const soil = new MeshStandardMaterial({ color: '#777a70', roughness: 0.97 });
const cutBank = new MeshStandardMaterial({ color: '#5d6256', roughness: 1, side: DoubleSide });
const rock = new MeshStandardMaterial({ color: '#8b9090', roughness: 0.91, flatShading: true });

function radial(angle: number, radius = 1) {
  return new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
}

function corner(side: number) {
  return radial((side + 0.5) * angleStep);
}

function geometry(points: Vector2[], heights: number[], indices: number[]) {
  const mesh = new BufferGeometry();
  mesh.setAttribute('position', new Float32BufferAttribute(points.flatMap((p, index) => [p.x, heights[index], p.y]), 3));
  mesh.setAttribute('uv', new Float32BufferAttribute(points.flatMap(p => [p.x * 0.82, p.y * 0.82]), 2));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  return mesh;
}

function surface(points: Vector2[], y: number) {
  const indices = ShapeUtils.triangulateShape(points, []).flatMap(([a, b, c]) => {
    const ab = points[b].clone().sub(points[a]);
    const ac = points[c].clone().sub(points[a]);
    return ab.cross(ac) < 0 ? [a, b, c] : [a, c, b];
  });
  return geometry(points, points.map(() => y), indices);
}

function strip(top: Vector2[], topY: number, bottom: Vector2[], bottomY: number) {
  const length = top.length;
  const indices = Array.from({ length: length - 1 }, (_, i) =>
    [i, i + length, i + 1, i + length, i + length + 1, i + 1]).flat();
  return geometry([...top, ...bottom], [...top.map(() => topY), ...bottom.map(() => bottomY)], indices);
}

type Bank = { shore: Vector2[]; waterline: Vector2[]; rim: Vector2[] };

function tile(waterline: Vector2[], banks: Bank[], rocks: Vector2[]) {
  const group = new Group();
  const foundation = new Mesh(new CylinderGeometry(1, 0.998, 0.495, 6),
    new MeshStandardMaterial({ color: '#434843', roughness: 1 }));
  foundation.name = 'foundation';
  foundation.position.y = baseY - 0.495 / 2;
  group.add(foundation);
  const ledges = banks.map(({ shore, rim }) => surface([...shore, ...rim.slice(1, -1)], 0));
  const faces = banks.flatMap(({ shore, waterline, rim }) => [
    strip(shore, 0, waterline, waterY - 0.016), strip(rim, 0, rim, baseY),
  ]);
  group.add(new Mesh(mergeGeometries(ledges), soil), new Mesh(mergeGeometries(faces), cutBank));
  const water = new Mesh(surface(waterline, waterY),
    new MeshPhysicalMaterial({ color: '#2d5262', roughness: 0.2, ior: 1.333, clearcoat: 0.55 }));
  water.name = 'water';
  group.add(water);
  const stones = rocks.map(({ x, y }, index) => new DodecahedronGeometry(index % 2 ? 0.082 : 0.125)
    .scale(1.15, 0.54, 0.78).rotateY(index * 2.4).translate(x, 0.012, y));
  group.add(new Mesh(mergeGeometries(stones), rock));
  return group;
}

function between(start: number, end: number) {
  const count = (end - start + 6) % 6 || 6;
  return Array.from({ length: count }, (_, i) => corner(start + i));
}

function through(endSide: number) {
  const curve = endSide === 1 ? new ArcCurve(apothem, 0.5, 0.5, -Math.PI / 2, -7 * Math.PI / 6, true) :
    new QuadraticBezierCurve(radial(0, apothem), new Vector2(), radial(endSide * angleStep, apothem));
  const samples = 14;
  const shore = (sign: number, halfWidth: number) => Array.from({ length: samples + 1 }, (_, index) => {
    const t = index / samples;
    const direction = index === 0 ? new Vector2(-1, 0) :
      index === samples ? radial(endSide * angleStep) : curve.getTangent(t);
    const scallop = Math.sin(Math.PI * t) * (0.017 * Math.cos(5 * Math.PI * t + sign) - 0.011);
    return curve.getPoint(t).addScaledVector(new Vector2(-direction.y, direction.x), sign * (halfWidth + scallop));
  });
  const banks = [1, -1].map(sign => {
    const rim = sign === 1 ? between(endSide, 0) : between(0, endSide).reverse();
    const dry = shore(sign, 0.425);
    return { shore: dry, waterline: shore(sign, 0.31), rim: [dry.at(-1)!, ...rim, dry[0]] };
  });
  const stones = [corner(1), corner(Math.max(3, endSide + 1)), corner(5)]
    .map((p, index) => p.multiplyScalar(0.84 - 0.045 * (index % 2)));
  return tile([...banks[0].waterline, ...[...banks[1].waterline].reverse()], banks, stones);
}

export const riverStraight = () => through(3);
export const riverBend = () => through(2);
export const riverTightBend = () => through(1);

export function riverEnd() {
  const outline = (width: number, bowl: number) => [
    new Vector2(apothem, width),
    ...Array.from({ length: 19 }, (_, i) => {
      const angle = Math.PI * (0.5 + i / 18);
      return new Vector2(0.14 + bowl * Math.cos(angle), width * Math.sin(angle));
    }),
    new Vector2(apothem, -width),
  ];
  const shore = outline(0.425, 0.65);
  const waterline = outline(0.31, 0.53);
  const rim = [shore.at(-1)!, ...between(0, 0).reverse(), shore[0]];
  return tile(waterline, [{ shore, waterline, rim }], [corner(1), corner(2), corner(4)].map(point => point.multiplyScalar(0.83)));
}
