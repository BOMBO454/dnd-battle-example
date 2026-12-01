import {
  AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, DirectionalLight, DodecahedronGeometry,
  Float32BufferAttribute, Group, IcosahedronGeometry, MathUtils,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, OrthographicCamera, PlaneGeometry,
  Quaternion, Scene, SRGBColorSpace, TetrahedronGeometry, Vector3, WebGLRenderer,
} from 'three';
import type { Die, Roll } from './combat';

const axis = new Vector3(0, 0, 1);
const colors = { 4: '#42536f', 6: '#8b483c', 8: '#57508a', 10: '#3a5967', 12: '#725238', 20: '#233e66' };

function tenFaces() {
  const coordinates: number[] = [];
  const tilt = Math.PI / 5;
  const rise = 0.09;
  const tip = rise * (1 + Math.cos(tilt)) / (1 - Math.cos(tilt));
  const ring = Array.from({ length: 10 }, (_, index) =>
    new Vector3(Math.cos(index * tilt) * 0.85, index % 2 ? -rise : rise, Math.sin(index * tilt) * 0.85));
  function triangle(a: Vector3, b: Vector3, c: Vector3) {
    const positive = b.clone().sub(a).cross(c.clone().sub(a)).dot(a) > 0;
    coordinates.push(...a.toArray(), ...(positive ? b : c).toArray(), ...(positive ? c : b).toArray());
  }
  for (const sign of [-1, 1]) {
    const pole = new Vector3(0, tip * sign, 0);
    for (let index = sign === 1 ? 0 : 1; index < 10; index += 2) {
      const [a, b, c] = [ring[index], ring[(index + 1) % 10], ring[(index + 2) % 10]];
      triangle(pole, a, b);
      triangle(pole, b, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(coordinates, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function buildDie(sides: Die) {
  const geometry = sides === 20 ? new IcosahedronGeometry(0.85) :
    sides === 8 ? new OctahedronGeometry(0.9) : sides === 10 ? tenFaces() : sides === 12 ? new DodecahedronGeometry(0.9) :
    sides === 4 ? new TetrahedronGeometry(0.97) : new BoxGeometry(1.05, 1.05, 1.05);
  const group = new Group();
  group.add(new Mesh(geometry, new MeshStandardMaterial({ color: colors[sides], roughness: 0.43, metalness: 0.12 })));
  const faces = new Map<string, { normal: Vector3; center: Vector3; triangles: number }>();
  const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
  const vertices = triangles.getAttribute('position');
  for (let index = 0; index < vertices.count; index += 3) {
    const a = new Vector3().fromBufferAttribute(vertices, index);
    const b = new Vector3().fromBufferAttribute(vertices, index + 1);
    const c = new Vector3().fromBufferAttribute(vertices, index + 2);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const key = normal.toArray().map(value => Math.round(value * 1000)).join(',');
    const face = faces.get(key) ?? { normal, center: new Vector3(), triangles: 0 };
    face.center.add(a.add(b).add(c).divideScalar(3));
    face.triangles++;
    faces.set(key, face);
  }
  if (triangles !== geometry) triangles.dispose();
  const labelGeometry = new PlaneGeometry(sides === 6 ? 0.64 : 0.42, sides === 6 ? 0.64 : 0.42);
  const rotations: Quaternion[] = [];
  let value = 0;
  for (const { normal, center, triangles } of faces.values()) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const context = canvas.getContext('2d')!;
    context.font = '700 59px system-ui';
    context.fillStyle = '#fff6db';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(++value), 48, 47);
    if (value === 6 || value === 9) context.fillRect(39, 73, 18, 3);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const label = new Mesh(labelGeometry, new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    label.quaternion.setFromUnitVectors(axis, normal);
    label.position.copy(center.divideScalar(triangles)).addScaledVector(normal, 0.006);
    rotations.push(label.quaternion.clone().invert());
    group.add(label);
  }
  if (rotations.length !== sides) throw new Error(`Invalid dice mesh: d${sides}`);
  return { group, rotations };
}

export class DiceTray {
  private renderer?: WebGLRenderer;
  private readonly models = new Map<Die, ReturnType<typeof buildDie>>();
  private hideTimer?: number;

  constructor(private readonly panel: HTMLElement) {}

  dismiss() {
    clearTimeout(this.hideTimer);
    this.panel.hidden = true;
  }

  async show(rolls: Roll[], title: string, result: string) {
    if (!rolls.length) return;
    clearTimeout(this.hideTimer);
    this.panel.hidden = false;
    const displayed = rolls.slice(0, 12);
    this.panel.querySelector('strong')!.textContent = displayed.length === rolls.length ? title :
      `${title} · ${displayed.length} из ${rolls.length} кубиков`;
    const output = this.panel.querySelector('p')!;
    output.textContent = 'Бросок…';
    const container = this.panel.querySelector('div')!;
    try {
      if (!this.renderer) {
        this.renderer = new WebGLRenderer({ alpha: true, antialias: true });
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        container.append(this.renderer.domElement);
      }
      const renderer = this.renderer;
      const scene = new Scene();
      const light = new DirectionalLight('#fff0e2', 2.8);
      light.position.set(-2, 4, 6);
      scene.add(light, new AmbientLight('#d2dcff', 2.05));
      const columns = Math.min(6, displayed.length);
      const rows = Math.ceil(displayed.length / columns);
      const width = Math.min(520, window.innerWidth - 46);
      const height = Math.min(240, Math.max(130, rows * 76));
      const space = Math.max(columns * 1.9, rows * 1.9 * width / height);
      const camera = new OrthographicCamera(-space / 2, space / 2, space / 2 * height / width,
        -space / 2 * height / width, 0.1, 25);
      camera.position.z = 9;
      renderer.setSize(width, height);
      const dice = displayed.map(({ die, value }, index) => {
        if (!this.models.has(die)) this.models.set(die, buildDie(die));
        const model = this.models.get(die)!;
        const group = model.group.clone();
        const row = Math.floor(index / columns);
        const rowLength = Math.min(columns, displayed.length - row * columns);
        const x = (index % columns - (rowLength - 1) / 2) * 1.72;
        const y = ((rows - 1) / 2 - row) * 1.72;
        const finish = model.rotations[value - 1];
        scene.add(group);
        return { group, x, y, finish, index };
      });
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        for (const { group, x, y, finish } of dice) {
          group.position.set(x, y, 0);
          group.quaternion.copy(finish);
        }
        renderer.render(scene, camera);
      } else {
        await new Promise<void>((resolve, reject) => {
          const start = performance.now();
          const frame = (time: number) => {
            const t = Math.min(1, (time - start) / 850);
            for (const { group, x, y, finish, index } of dice) {
              const travel = MathUtils.smoothstep(t, 0, 1);
              group.position.set(x + (1 - travel) * (index % 2 ? 1.3 : -1.3),
                y + Math.sin(t * Math.PI) * (1 - t) * 1.7, 0);
              group.rotation.set(t * (17 + index % 3), t * (14 - index % 4) + index, t * 9 + index);
              group.quaternion.slerp(finish, MathUtils.smoothstep(t, 0.66, 1));
            }
            try {
              renderer.render(scene, camera);
            } catch (error) {
              reject(error);
              return;
            }
            if (t < 1) requestAnimationFrame(frame);
            else resolve();
          };
          requestAnimationFrame(frame);
        });
      }
    } catch (error) {
      console.warn('3D dice rendering is unavailable', error);
    }
    output.textContent = result;
    this.hideTimer = window.setTimeout(() => { this.panel.hidden = true; }, 1350);
  }
}
