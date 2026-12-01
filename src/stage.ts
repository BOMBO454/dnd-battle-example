import {
  ACESFilmicToneMapping, AmbientLight, Box3, BoxGeometry, CanvasTexture, Color, CylinderGeometry,
  DirectionalLight, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, MOUSE,
  OrthographicCamera, PCFShadowMap, PerspectiveCamera, Plane, PointLight, QuadraticBezierCurve3, Quaternion, Raycaster, RingGeometry,
  Scene, SRGBColorSpace, TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import type { Material, Object3D } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { areaBoundary, center, edgeBetween, edgeTransform, footprint, footprintCenter, heightAt, hexKey, isPlayable, nearestHex, neighbor,
  onBoard, placementKey, risePerFoot } from './board';
import type { Hex, Movement, Placement } from './board';
import { scenes, waterPaths } from './layout';
import type { LightSource, Piece, SceneLayout } from './layout';
import { models, movementFor } from './models/catalog';
import type { ModelId } from './models/catalog';
import type { CreateAsset } from './models/assets';
import { GroundFog } from './fog';
import { riverMaterial } from './water';
import { riverTiles } from './river';
import type { RiverTile } from './river';

const startCamera = new Vector3(9.4, 13.5, 15.6);
const target = new Vector3(0, -0.26, 0);
export type CameraView = { azimuth: number; elevation: number; fov?: number };
const initialDirection = startCamera.clone().sub(target);
export const cameraPresets = {
  tabletop: {
    azimuth: Math.round(MathUtils.radToDeg(Math.atan2(initialDirection.x, initialDirection.z))),
    elevation: Math.round(MathUtils.radToDeg(Math.asin(initialDirection.y / initialDirection.length()))),
  },
  top: { azimuth: 0, elevation: 89, fov: 0 },
  low: { azimuth: 38, elevation: 22, fov: 0 },
  isometric: { azimuth: 45, elevation: 35, fov: 0 },
  perspective: { azimuth: 31, elevation: 37, fov: 50 },
} satisfies Record<string, CameraView>;

export function normalizeCameraView(view: CameraView): CameraView {
  return {
    azimuth: MathUtils.clamp(view.azimuth, -180, 180),
    elevation: MathUtils.clamp(view.elevation, 20, 89),
    fov: view.fov ? MathUtils.clamp(view.fov, 1, 85) : 0,
  };
}

const highlight = '#e3ebff';
const floorPlane = new Plane(new Vector3(0, 1, 0), 0);
const overlayCapacity = Math.max(...Object.values(scenes).map(scene => scene.cells.length));

function stoneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const context = canvas.getContext('2d')!;
  let state = 81;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const pixels = context.createImageData(192, 192);
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      const offset = (y * 192 + x) * 4;
      const shade = 229 + (random() - 0.5) * 22 + Math.sin(x / 8 + Math.sin(y / 25) * 3) * 2;
      pixels.data.set([shade, shade, shade, 255], offset);
    }
  }
  context.putImageData(pixels, 0, 0);
  for (let line = 0; line < 6; line++) {
    const x = random() * 192;
    const y = random() * 192;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 5, y + 3);
    context.lineTo(x + 7, y + 11);
    context.lineTo(x + 13, y + 14);
    context.strokeStyle = '#bdbdbd';
    context.lineWidth = 0.75;
    context.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function tableMaterials() {
  const texture = stoneTexture();
  const deck = ['#a8a9ae', '#afb0b5', '#a0a3ab', '#b8b8ba', '#a4a8b0', '#aeaeb5'].map(color =>
    new MeshStandardMaterial({ color, map: texture, roughness: 0.92 }),
  );
  const rubble = new MeshStandardMaterial({ color: '#b3a496', map: texture, roughness: 0.98 });
  return { deck, rubble, water: riverMaterial() };
}

const raisedGeometry = new CylinderGeometry(0.984, 0.984, 1, 6);
const raisedMaterial = new MeshStandardMaterial({ color: '#77797e', roughness: 0.91 });
const mortarGeometry = new CylinderGeometry(0.988, 0.988, 0.018, 6);
const mortarMaterial = new MeshStandardMaterial({ color: '#5e6069', roughness: 0.96 });
function buildTile(hex: Hex, rough: boolean, createAsset: CreateAsset, { deck, rubble, water }: ReturnType<typeof tableMaterials>,
  height: number, floorHeight: number, river?: RiverTile) {
  const { q, r } = hex;
  const { x, z } = center(hex);
  const shade = Math.abs(q * 31 + r * 71 + q * r * 17) % deck.length;
  const stack = createAsset(river?.model ?? (rough ? 'rubble' : 'floor'));
  if (river) stack.rotation.y = -river.rotation * Math.PI / 3;
  stack.traverse(object => {
    if (!(object instanceof Mesh)) return;
    if (object.name === 'surface') object.material = rough ? rubble : deck[shade];
    if (object.name === 'water') object.material = water;
    object.castShadow = object.name !== 'foundation' && object.name !== 'water';
    object.receiveShadow = true;
  });
  const supportHeight = height - floorHeight;
  if (supportHeight > 0) {
    const support = new Mesh(raisedGeometry, raisedMaterial);
    support.scale.y = supportHeight;
    support.position.y = -supportHeight / 2 - 0.833;
    support.castShadow = support.receiveShadow = true;
    stack.add(support);
    for (let course = 0.23; course < supportHeight; course += 0.27) {
      const mortar = new Mesh(mortarGeometry, mortarMaterial);
      mortar.position.y = -0.833 - course;
      mortar.receiveShadow = true;
      stack.add(mortar);
    }
  }
  stack.position.set(x, height, z);
  return stack;
}

function batchTiles(tiles: Group[]) {
  const groups = new Map<string, Mesh[]>();
  for (const tile of tiles) {
    tile.updateMatrixWorld(true);
    tile.traverse(object => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const key = `${object.geometry.uuid}/${materials.map(material => material.uuid).join(',')}/${object.castShadow}`;
      const group = groups.get(key);
      if (group) group.push(object);
      else groups.set(key, [object]);
    });
  }
  const batch = new Group();
  for (const objects of groups.values()) {
    const first = objects[0];
    const mesh = new InstancedMesh(first.geometry, first.material, objects.length);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    objects.forEach((object, index) => mesh.setMatrixAt(index, object.matrixWorld));
    mesh.instanceMatrix.needsUpdate = true;
    batch.add(mesh);
  }
  return batch;
}

function setTransform(group: Group, placement: Placement, model: ModelId, rotation: number) {
  if (placement.kind === 'edge') {
    const { x, z, yaw } = edgeTransform(placement.edge);
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
  } else {
    const { x, z } = footprintCenter(placement.hex, movementFor(model, rotation));
    group.position.set(x, 0, z);
    group.rotation.y = rotation * Math.PI / 3;
  }
}

type Segment = { from: Vector3; to: Vector3; height: number; duration: number; climb?: boolean };
type Hop = {
  group: Group;
  started: number;
  segments: Segment[];
  flight: boolean;
  complete: () => void;
};

type WallFade = { materials: Map<Material, Material>; restore: () => void };
type Drop = { group: Object3D; starts: number; duration: number; height: number; ground: number; fade?: WallFade; complete?: () => void };
const assemblyDuration = 2000;
const assemblyDropDuration = 490;
type Pose = { body: Group; started: number; x: number; z: number; strength: number };

function wallFade(group: Object3D): WallFade {
  const materials = new Map<Material, Material>();
  const resets: (() => void)[] = [];
  function clone(material: Material) {
    let copy = materials.get(material);
    if (!copy) {
      copy = material.clone();
      copy.onBeforeCompile = material.onBeforeCompile;
      copy.transparent = true;
      copy.depthWrite = false;
      copy.opacity = 0;
      materials.set(material, copy);
    }
    return copy;
  }
  group.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const original = object.material as Material | Material[];
    const shadow = object.castShadow;
    object.material = Array.isArray(original) ? original.map(clone) : clone(original);
    object.castShadow = false;
    resets.push(() => {
      object.material = original;
      object.castShadow = shadow;
    });
  });
  return { materials, restore: () => {
    resets.forEach(reset => reset());
    materials.forEach(material => material.dispose());
  } };
}

function floorMarker(size: number, color: string, opacity: number) {
  return new InstancedMesh(new CylinderGeometry(size, size, 0.003, 6),
    new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), overlayCapacity);
}

function lineMarkers(color: string, opacity: number, capacity: number) {
  return new InstancedMesh(new BoxGeometry(1, 0.012, 1),
    new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), capacity);
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly ortho = new OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
  private readonly perspective = new PerspectiveCamera(50, 1, 0.1, 120);
  private camera: OrthographicCamera | PerspectiveCamera = this.ortho;
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly outline: OutlinePass;
  private readonly ao: GTAOPass;
  private readonly renderPass: RenderPass;
  private tiles: Group[] = [];
  private tileBatch?: Group;
  private readonly tileMaterials = tableMaterials();
  private layout = scenes.courtyard;
  private readonly resize: () => void;
  private viewDistance = startCamera.distanceTo(target);
  private preferredView: CameraView;
  private readonly key = new DirectionalLight('#f9f4f0', 2.45);
  private readonly rim = new DirectionalLight('#e9ebf5', 1.22);
  private readonly fill = new AmbientLight('#e0e6f4', 0.95);
  private readonly lamps = new Group();
  private readonly floorStairs = new Group();
  private readonly floorStairMarker = new MeshBasicMaterial({ color: '#ffc876', transparent: true, opacity: 0.9, depthWrite: false });
  private readonly daylight = new PointLight('#d9e8ff', 420, 22, 2);
  private river = new Map<string, RiverTile>();
  private lampSources: LightSource[] = [];
  private fallen = new Set<string>();
  private lampKey = '';
  private sourceKey = '';
  private lightingEnabled = true;
  private readonly heroBase = new MeshStandardMaterial({ color: '#4285d7', roughness: 0.7 });
  private readonly enemyBase = new MeshStandardMaterial({ color: '#bf5f4e', roughness: 0.7 });
  private readonly poses = new Map<string, Pose>();
  private readonly faithRings = new Map<string, Mesh>();
  private ownerRing?: Mesh;
  private ownedId?: string;
  private readonly ownerMaterial = new MeshBasicMaterial({ color: '#46e8c1', transparent: true, opacity: 0.96, depthWrite: false });
  private readonly faithMaterial = new MeshBasicMaterial({ color: '#ffcb65', transparent: true, opacity: 0.82, depthWrite: false });
  private trajectory?: Mesh<TubeGeometry, MeshBasicMaterial>;
  private trajectoryKey = '';
  private trajectoryEnds = 0;
  private shadowDirty = true;
  private readonly roots = new Map<string, Group>();
  private readonly rootIds = new WeakMap<Object3D, string>();
  private readonly ray = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly tileCursor = new Mesh(new CylinderGeometry(0.947, 0.947, 0.004, 6),
    new MeshBasicMaterial({ color: highlight, transparent: true, opacity: 0.26, depthWrite: false }));
  private readonly ghostMaterial = new MeshBasicMaterial({
    color: highlight, transparent: true, opacity: 0.32, depthWrite: false,
  });
  private readonly ringGeometry = new RingGeometry(0.87, 1, 48);
  private readonly rangeMarkers = floorMarker(0.902, '#afc9fa', 0.08);
  private readonly rangeOutline = lineMarkers('#c4d9ff', 0.9, overlayCapacity * 6);
  private readonly routeLine = lineMarkers('#ffe7a7', 0.96, overlayCapacity);
  private readonly routeDots = floorMarker(0.105, '#f3e8b8', 0.9);
  private readonly spellMarkers = floorMarker(0.92, '#ff9265', 0.43);
  private readonly spellOutline = lineMarkers('#ffbe96', 0.94, overlayCapacity * 6);
  private readonly fog = new GroundFog();
  private concealed = new Set<string>();
  private readonly hops = new Set<Hop>();
  private readonly drops = new Set<Drop>();
  private readonly rings = new Map<Mesh<RingGeometry, MeshBasicMaterial>, number>();
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private ghost?: { model: ModelId; object: Group };
  private previewKey?: string;
  private routeKey = '';
  private spellKey = '';
  private dirty = true;

  constructor(container: HTMLElement, private readonly createAsset: CreateAsset, view: CameraView = cameraPresets.tabletop) {
    this.preferredView = normalizeCameraView(view);
    this.renderer = new WebGLRenderer({ powerPreference: 'high-performance', antialias: true, alpha: true });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', 'Интерактивная 3D-сцена');
    container.append(this.canvas);
    const key = this.key;
    key.position.set(-8, 16, 8.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = key.shadow.camera.bottom = -10;
    key.shadow.camera.right = key.shadow.camera.top = 10;
    key.shadow.camera.near = 0.8;
    key.shadow.camera.far = 42;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 4.5;
    key.shadow.intensity = 0.88;
    this.rim.position.set(6, 8, -8);
    this.scene.add(key, this.rim, this.fill, this.lamps);
    this.tileCursor.visible = false;
    this.tileCursor.renderOrder = 2;
    const overlays = [this.rangeMarkers, this.rangeOutline, this.routeLine, this.routeDots,
      this.spellMarkers, this.spellOutline];
    for (const [index, markers] of overlays.entries()) {
      markers.count = 0;
      markers.frustumCulled = false;
      markers.renderOrder = index + 1;
    }
    this.scene.add(this.tileCursor, ...overlays, this.fog.mesh);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.ROTATE };
    this.controls.minZoom = 0.66;
    this.controls.maxZoom = 3;
    this.controls.minPolarAngle = MathUtils.degToRad(1);
    this.controls.maxPolarAngle = MathUtils.degToRad(70);
    this.controls.enableDamping = true;
    this.controls.enableZoom = true;
    this.controls.zoomSpeed = 0.82;
    this.controls.addEventListener('change', () => { if (this.lampSources.length > 8) this.updateLamps();
      this.dirty = true; });
    this.resetCamera();

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    const ao = new GTAOPass(this.scene, this.camera, 1, 1);
    this.ao = ao;
    ao.updateGtaoMaterial({ radius: 0.39, distanceFallOff: 0.58, scale: 1.1, samples: 12 });
    ao.blendIntensity = 0.72;
    this.composer.addPass(ao);
    this.outline = new OutlinePass(new Vector2(1, 1), this.scene, this.camera);
    this.outline.visibleEdgeColor.set(highlight);
    this.outline.hiddenEdgeColor.set('#455267');
    this.outline.edgeStrength = 3.2;
    this.outline.edgeThickness = 1;
    this.composer.addPass(this.outline);
    // The mist overlays the board without contributing to depth and normal effects.
    for (const pass of [ao, this.outline]) {
      const render = pass.render.bind(pass);
      pass.render = (...args: Parameters<typeof render>) => {
        const visible = this.fog.mesh.visible;
        this.fog.mesh.visible = false;
        try {
          render(...args);
        } finally {
          this.fog.mesh.visible = visible;
        }
      };
    }
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new FXAAPass());

    this.resize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      const ratio = width / height;
      const scale = (this.layout.radius + 1) / 5;
      const halfHeight = Math.max(7.4 * scale, 9.15 * scale / ratio);
      this.ortho.left = -halfHeight * ratio;
      this.ortho.right = halfHeight * ratio;
      this.ortho.top = halfHeight;
      this.ortho.bottom = -halfHeight;
      this.perspective.aspect = ratio;
      this.perspective.fov = this.preferredView.fov || 50;
      this.viewDistance = this.camera === this.ortho ? Math.max(startCamera.distanceTo(target), halfHeight * 3.25) :
        halfHeight * (1 + this.perspective.fov * 0.0025) / Math.tan(MathUtils.degToRad(this.perspective.fov / 2));
      this.controls.minDistance = this.viewDistance * 0.28;
      this.controls.maxDistance = this.viewDistance * 2.6;
      this.camera.position.sub(this.controls.target).setLength(this.viewDistance).add(this.controls.target);
      this.camera.near = this.camera === this.ortho ? 0.1 : Math.max(0.1, this.viewDistance * 0.025);
      this.camera.far = Math.max(120, this.viewDistance + halfHeight * 4 + 10);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(width, height);
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);
      this.dirty = true;
    };
    new ResizeObserver(this.resize).observe(container);
    this.resize();
    this.setCameraView(this.preferredView);
    this.renderer.setAnimationLoop(time => this.frame(time));
  }

  resetCamera() {
    this.applyCameraView(this.preferredView, true);
  }

  getCameraView(): CameraView {
    return {
      azimuth: Math.round(MathUtils.radToDeg(this.controls.getAzimuthalAngle())),
      elevation: Math.round(90 - MathUtils.radToDeg(this.controls.getPolarAngle())),
      fov: this.preferredView.fov ?? 0,
    };
  }

  onCameraChange(callback: () => void) {
    this.controls.addEventListener('change', callback);
  }

  setCameraView(view: CameraView) {
    const oldFov = this.preferredView.fov;
    this.preferredView = normalizeCameraView(view);
    const camera = this.preferredView.fov ? this.perspective : this.ortho;
    if (camera !== this.camera) {
      camera.position.copy(this.camera.position);
      camera.quaternion.copy(this.camera.quaternion);
      camera.zoom = 1;
      this.camera = this.controls.object = camera;
      this.renderPass.camera = this.ao.camera = this.outline.renderCamera = camera;
      this.ao.gtaoMaterial.defines.PERSPECTIVE_CAMERA = camera === this.perspective ? 1 : 0;
      this.ao.gtaoMaterial.needsUpdate = true;
      const mask = this.outline.prepareMaskMaterial;
      mask.fragmentShader = mask.fragmentShader.replace(/(?:orthographic|perspective)DepthToViewZ/g,
        camera === this.perspective ? 'perspectiveDepthToViewZ' : 'orthographicDepthToViewZ');
      mask.needsUpdate = true;
      this.resize();
    } else if (oldFov !== this.preferredView.fov) {
      this.resize();
    }
    this.applyCameraView(this.preferredView);
  }

  private applyCameraView({ azimuth, elevation }: CameraView, recenter = false) {
    this.controls.enableDamping = false;
    this.controls.update(0);
    if (recenter) {
      this.controls.target.copy(target).add(new Vector3(0, (this.layout.floorElevation ?? 0) * risePerFoot, 0));
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
    }
    const theta = MathUtils.degToRad(azimuth);
    const phi = MathUtils.degToRad(90 - elevation);
    this.camera.position.setFromSphericalCoords(this.viewDistance, phi, theta).add(this.controls.target);
    this.controls.update(0);
    this.camera.updateMatrixWorld();
    this.controls.enableDamping = true;
    this.dirty = true;
  }

  private add(piece: Piece) {
    const group = this.createPiece(piece.model);
    this.prepareBoardModel(group);
    this.transformPiece(group, piece.placement, piece.model, piece.rotation);
    group.updateMatrixWorld(true);
    this.roots.set(piece.id, group);
    this.rootIds.set(group, piece.id);
    group.visible = !this.concealed.has(piece.id);
    this.scene.add(group);
    this.shadowDirty = true;
    this.dirty = true;
    return group;
  }

  private prepareBoardModel(group: Group) {
    group.traverse(object => {
      if (!(object instanceof Mesh)) return;
      object.castShadow = object.receiveShadow = true;
      object.material = Array.isArray(object.material)
        ? object.material.map(material => this.fog.modelMaterial(material))
        : this.fog.modelMaterial(object.material);
    });
  }

  private createPiece(model: ModelId) {
    const body = this.createAsset(model);
    const { category } = models[model];
    if (category !== 'hero' && category !== 'enemy') return body;
    body.name = 'miniature-body';
    const base = this.createAsset(model === 'colossus' ? 'largeBase' : 'unitBase');
    base.name = 'miniature-base';
    base.traverse(object => {
      if (object instanceof Mesh && object.name.startsWith('team')) object.material = category === 'hero' ? this.heroBase : this.enemyBase;
    });
    const group = new Group();
    group.add(base, body);
    return group;
  }

  private height(hex: Hex) {
    return heightAt(hex, this.layout.heights) * risePerFoot;
  }

  private placementHeight(placement: Placement) {
    return placement.kind === 'hex' ? this.height(placement.hex) :
      Math.max(this.height(placement.edge.hex), this.height(neighbor(placement.edge)));
  }

  private transformPiece(group: Group, placement: Placement, model: ModelId, rotation: number) {
    setTransform(group, placement, model, rotation);
    group.position.y = this.placementHeight(placement);
    if (model === 'stairs' && placement.kind === 'edge') {
      const start = center(placement.edge.hex);
      const endHex = neighbor(placement.edge);
      const end = center(endHex);
      const firstIsHigher = this.height(placement.edge.hex) > this.height(endHex);
      group.position.y = Math.min(this.height(placement.edge.hex), this.height(endHex));
      group.rotation.y = Math.atan2(start.z - end.z, end.x - start.x) + (firstIsHigher ? Math.PI : 0);
    }
  }

  setLanterns(sources: LightSource[]) {
    const key = sources.map(source => hexKey(source.hex)).join(';');
    if (key === this.sourceKey) return;
    this.sourceKey = key;
    this.lampSources = sources;
    this.updateLamps();
  }

  private updateLamps() {
    const target = this.controls.target;
    const lamps = this.lampSources.map(source => ({ source, ...center(source.hex) }))
      .sort((a, b) => Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z))
      .slice(0, 8);
    const key = lamps.map(({ source }) => hexKey(source.hex)).join(';');
    if (this.lampKey === key && this.lamps.children.length === lamps.length) return;
    this.lampKey = key;
    while (this.lamps.children.length > lamps.length) this.lamps.children.at(-1)!.removeFromParent();
    for (const [index, { source, x, z }] of lamps.entries()) {
      const light = (this.lamps.children[index] as PointLight | undefined) ?? new PointLight('#ffc490', 55, 0, 2);
      light.distance = (source.dim / 5) * 1.73 + 2.7;
      light.position.set(x, this.height(source.hex) + 1.53, z);
      if (!light.parent) this.lamps.add(light);
    }
    this.dirty = true;
  }

  setFogDensity(density: number) {
    this.fog.setDensity(density);
    this.dirty = true;
  }

  setLighting(enabled: boolean) {
    this.lightingEnabled = enabled;
    const background = enabled ? this.layout.light?.background : 'bright';
    this.key.intensity = background === 'dark' ? 0.54 : background === 'dim' ? 1.25 : 2.45;
    this.rim.intensity = background === 'dark' ? 0.3 : background === 'dim' ? 0.7 : 1.22;
    this.fill.intensity = background === 'dark' ? 0.40 : background === 'dim' ? 0.63 : 0.95;
    this.lamps.visible = Boolean(enabled);
    this.daylight.visible = enabled;
    this.shadowDirty = this.dirty = true;
  }

  open(layout: SceneLayout, pieces: Piece[], complete: () => void, animate = true, preserveView = false) {
    this.select();
    this.setOwner();
    this.clearPreview();
    this.showRange([]);
    this.fog.clear();
    this.clearTrajectory();
    this.poses.clear();
    this.fallen.clear();
    for (const ring of this.faithRings.values()) ring.removeFromParent();
    this.faithRings.clear();
    this.setFog([], new Set());
    for (const drop of this.drops) drop.fade?.restore();
    this.drops.clear();
    this.hops.clear();
    for (const ring of this.rings.keys()) {
      this.scene.remove(ring);
      ring.material.dispose();
    }
    this.rings.clear();
    for (const group of this.roots.values()) this.scene.remove(group);
    this.roots.clear();
    for (const tile of this.tiles) this.scene.remove(tile);
    this.removeTileBatch();
    this.layout = layout;
    this.river = this.mapRiverTiles();
    this.tiles = layout.cells.map(hex => this.createTile(hex));
    this.scene.add(...this.tiles);
    this.fog.setBoard(layout.cells, layout.radius, layout.heights);
    this.buildFloorStairs();
    this.daylight.removeFromParent();
    if (layout.outdoorsFromRow !== undefined) {
      this.daylight.position.set(0, 10, (layout.outdoorsFromRow + layout.radius) * 0.75);
      this.scene.add(this.daylight);
    }
    this.lampKey = this.sourceKey = '';
    this.lampSources = [];
    this.updateLamps();
    this.setLanterns(layout.light?.sources ?? []);
    this.setLighting(this.lightingEnabled);
    const extent = layout.radius * 2.45 + 1.5;
    const shadowCamera = this.key.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -extent;
    shadowCamera.right = shadowCamera.top = extent;
    shadowCamera.updateProjectionMatrix();
    this.shadowDirty = true;
    if (!preserveView) {
      this.resize();
      this.resetCamera();
    }
    this.assemble(pieces, () => {
      for (const tile of this.tiles) this.scene.remove(tile);
      this.rebuildTileBatch();
      complete();
    }, animate);
  }

  private buildFloorStairs() {
    this.floorStairs.clear();
    for (const { lower, upper } of this.layout.floorStairs ?? []) {
      const onUpper = this.layout.floorElevation !== undefined;
      const height = (this.layout.floorElevation ?? this.layout.upperFloor?.floorElevation ?? 0) * risePerFoot;
      const from = center(lower);
      const to = center(upper);
      const stairs = this.createAsset('stairs');
      stairs.position.set((from.x + to.x) / 2, 0, (from.z + to.z) / 2);
      stairs.rotation.y = Math.atan2(from.z - to.z, to.x - from.x);
      stairs.scale.set(Math.hypot(to.x - from.x, to.z - from.z) / 1.65, height / (5 * risePerFoot), 1.38);
      this.prepareBoardModel(stairs);
      this.floorStairs.add(stairs);
      const landing = onUpper ? to : from;
      const marker = new Mesh(this.ringGeometry, this.floorStairMarker);
      marker.rotation.x = -Math.PI / 2;
      marker.scale.setScalar(0.74);
      marker.position.set(landing.x, (onUpper ? height : 0) + 0.026, landing.z);
      this.floorStairs.add(marker);
    }
    this.scene.add(this.floorStairs);
  }

  refreshTerrain(hex: Hex) {
    const index = this.layout.cells.findIndex(cell => cell.q === hex.q && cell.r === hex.r);
    if (index < 0 || !this.tileBatch) return;
    this.tiles[index] = this.createTile(hex);
    this.rebuildTileBatch();
    this.fog.setBoard(this.layout.cells, this.layout.radius, this.layout.heights);
    this.lampKey = '';
    this.updateLamps();
  }

  private createTile(hex: Hex) {
    const key = hexKey(hex);
    return buildTile(hex, this.layout.terrain.has(key), this.createAsset, this.tileMaterials, this.height(hex),
      (this.layout.floorElevation ?? 0) * risePerFoot, this.river.get(key));
  }

  refreshRivers(draft: Hex[] = []) {
    const previous = this.river;
    this.river = this.mapRiverTiles(draft);
    let changed = false;
    for (const [index, cell] of this.layout.cells.entries()) {
      const key = hexKey(cell);
      const before = previous.get(key);
      const after = this.river.get(key);
      if (before?.model === after?.model && before?.rotation === after?.rotation) continue;
      this.tiles[index] = this.createTile(cell);
      changed = true;
    }
    if (changed) this.rebuildTileBatch();
  }

  private mapRiverTiles(draft: Hex[] = []) {
    return new Map([...waterPaths(this.layout), draft].flatMap(path => [...riverTiles(path, this.layout.radius)]));
  }

  private rebuildTileBatch() {
    this.removeTileBatch();
    this.tileBatch = batchTiles(this.tiles);
    this.scene.add(this.tileBatch);
    this.shadowDirty = this.dirty = true;
  }

  private removeTileBatch() {
    if (!this.tileBatch) return;
    this.scene.remove(this.tileBatch);
    this.tileBatch.traverse(object => { if (object instanceof InstancedMesh) object.dispose(); });
    this.tileBatch = undefined;
  }

  private assemble(pieces: Piece[], complete: () => void, animate: boolean) {
    const objects = [
      ...this.tiles.map(group => ({ group, height: 3.25, fade: false })),
      ...pieces.map(piece => ({
        group: this.add(piece),
        height: piece.placement.kind === 'edge' ? 2.95 : 3.5,
        fade: piece.placement.kind === 'edge',
      })),
      ...this.floorStairs.children.map(group => ({ group, height: 3.25, fade: false })),
    ];
    if (!animate || this.reducedMotion.matches || objects.length === 0) {
      complete();
      return;
    }
    const diagonal = ({ position }: Object3D) => position.x + position.z;
    objects.sort((a, b) => diagonal(a.group) - diagonal(b.group));
    const first = diagonal(objects[0].group);
    const last = diagonal(objects[objects.length - 1].group);
    const start = performance.now();
    objects.forEach(({ group, height, fade }, index) => {
      const progress = last === first ? 0 : (diagonal(group) - first) / (last - first);
      this.scheduleDrop(group, start + progress * (assemblyDuration - assemblyDropDuration),
        last === first ? assemblyDuration : assemblyDropDuration, height, fade,
        index === objects.length - 1 ? complete : undefined);
    });
  }

  place(piece: Piece, complete: () => void) {
    const group = this.add(piece);
    if (this.reducedMotion.matches) {
      complete();
      return;
    }
    this.scheduleDrop(group, performance.now(), 450, 3.3, piece.placement.kind === 'edge', complete);
  }

  private scheduleDrop(group: Object3D, starts: number, duration: number, height: number, fade: boolean, complete?: () => void) {
    group.visible = false;
    this.drops.add({ group, starts, duration, height, ground: group.position.y, fade: fade ? wallFade(group) : undefined, complete });
    this.dirty = true;
  }

  update(piece: Piece) {
    const group = this.roots.get(piece.id)!;
    this.transformPiece(group, piece.placement, piece.model, piece.rotation);
    group.updateMatrixWorld(true);
    this.shadowDirty = true;
    this.dirty = true;
  }

  remove(id: string) {
    const group = this.roots.get(id)!;
    this.scene.remove(group);
    this.roots.delete(id);
    this.poses.delete(id);
    this.faithRings.delete(id);
    this.shadowDirty = true;
    this.dirty = true;
  }

  select(id?: string) {
    const object = id ? this.roots.get(id) : undefined;
    this.outline.selectedObjects = object ? [object] : [];
    this.dirty = true;
  }

  setOwner(id?: string) {
    if (id === this.ownedId) return;
    this.ownerRing?.removeFromParent();
    this.ownerRing = undefined;
    this.ownedId = id;
    const root = id ? this.roots.get(id) : undefined;
    if (root) {
      this.ownerRing = new Mesh(this.ringGeometry, this.ownerMaterial);
      this.ownerRing.rotation.x = -Math.PI / 2;
      this.ownerRing.position.y = 0.035;
      this.ownerRing.scale.setScalar(0.52);
      root.add(this.ownerRing);
    }
    this.dirty = true;
  }

  setFaith(ids: string[]) {
    const active = new Set(ids);
    for (const [id, ring] of this.faithRings) {
      if (active.has(id)) continue;
      ring.removeFromParent();
      this.faithRings.delete(id);
      this.dirty = true;
    }
    for (const id of active) {
      const group = this.roots.get(id);
      if (!group || this.faithRings.has(id)) continue;
      const ring = new Mesh(this.ringGeometry, this.faithMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.045;
      ring.scale.setScalar(0.63);
      group.add(ring);
      this.faithRings.set(id, ring);
      this.dirty = true;
    }
  }

  setFallen(ids: Set<string>) {
    for (const id of new Set([...this.fallen, ...ids])) {
      if (this.fallen.has(id) === ids.has(id)) continue;
      const body = this.roots.get(id)?.getObjectByName('miniature-body');
      if (!body) continue;
      body.rotation.z = ids.has(id) ? -1.32 : 0;
      body.position.y = ids.has(id) ? 0.19 : 0;
      this.shadowDirty = this.dirty = true;
    }
    this.fallen = ids;
  }

  showAttackArc(fromId?: string, toId?: string, linger = false) {
    const from = fromId ? this.roots.get(fromId) : undefined;
    const to = toId ? this.roots.get(toId) : undefined;
    if (!from || !to) {
      if (!this.trajectoryEnds) this.clearTrajectory();
      return;
    }
    const key = `${fromId}|${toId}|${linger}`;
    if (key === this.trajectoryKey) return;
    this.clearTrajectory();
    const start = from.position.clone().add(new Vector3(0, 0.69, 0));
    const end = to.position.clone().add(new Vector3(0, 0.72, 0));
    const middle = start.clone().lerp(end, 0.5);
    middle.y += MathUtils.clamp(start.distanceTo(end) * 0.15, 0.4, 1.4);
    const geometry = new TubeGeometry(new QuadraticBezierCurve3(start, middle, end), 24, 0.026, 6, false);
    this.trajectory = new Mesh(geometry, new MeshBasicMaterial({
      color: '#ffd995', transparent: true, opacity: linger ? 1 : 0.7, depthWrite: false,
    }));
    this.scene.add(this.trajectory);
    this.trajectoryKey = key;
    this.trajectoryEnds = linger ? performance.now() + 790 : 0;
    this.dirty = true;
  }

  private clearTrajectory() {
    if (!this.trajectory) return;
    this.trajectory.removeFromParent();
    this.trajectory.geometry.dispose();
    this.trajectory.material.dispose();
    this.trajectory = undefined;
    this.trajectoryKey = '';
    this.trajectoryEnds = 0;
    this.dirty = true;
  }

  lean(id: string, toward: string, damage = false) {
    if (this.reducedMotion.matches) return;
    const group = this.roots.get(id);
    const other = this.roots.get(toward);
    const body = group?.getObjectByName('miniature-body');
    if (!group || !other || !(body instanceof Group)) return;
    const direction = other.position.clone().sub(group.position).setY(0).normalize()
      .applyAxisAngle(new Vector3(0, 1, 0), -group.rotation.y);
    const sign = damage ? -1 : 1;
    this.poses.set(id, { body, started: performance.now(), x: direction.x * sign, z: direction.z * sign,
      strength: damage ? 0.24 : 0.31 });
    this.dirty = true;
  }

  pick(event: PointerEvent, includeModels = true) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    this.ray.setFromCamera(this.pointer, this.camera);
    const hits = includeModels ? this.ray.intersectObjects([...this.roots.values()].filter(group => group.visible), true) : [];
    let id: string | undefined;
    let object: Object3D | undefined = hits[0]?.object;
    while (object && !id) {
      id = this.rootIds.get(object);
      object = object.parent ?? undefined;
    }
    let point = this.ray.ray.intersectPlane(floorPlane, new Vector3());
    if (this.layout.heights) {
      const heights = [...new Set(this.layout.heights.values())].sort((a, b) => b - a);
      for (const height of heights) {
        const surface = new Plane(floorPlane.normal, -height * risePerFoot);
        const hit = this.ray.ray.intersectPlane(surface, new Vector3());
        if (hit && this.layout.heights.get(hexKey(nearestHex(hit))) === height) {
          point = hit;
          break;
        }
      }
      if (point?.y === 0 && this.height(nearestHex(point)) > 0) point = null;
    }
    if (point && this.layout.playable && !isPlayable(nearestHex(point), this.layout.radius, this.layout.playable)) point = null;
    return { id, point };
  }

  walkFloorStair(id: string, destination: Hex, height: number, complete: () => void) {
    const group = this.roots.get(id);
    if (!group || this.reducedMotion.matches) {
      complete();
      return;
    }
    const { x, z } = center(destination);
    const segment = { from: group.position.clone(), to: new Vector3(x, height * risePerFoot, z), height: 0.06, duration: 720 };
    this.hops.add({ group, started: performance.now(), segments: [segment], flight: false, complete });
    this.dirty = true;
  }

  clearPreview() {
    if (!this.trajectoryEnds) this.clearTrajectory();
    this.showRoute([]);
    this.showSpellArea([]);
    if (!this.previewKey) return;
    this.previewKey = undefined;
    if (this.ghost) this.ghost.object.visible = false;
    this.tileCursor.visible = false;
    this.dirty = true;
  }

  previewTerrain(hex: Hex) {
    const key = `terrain:${hexKey(hex)}`;
    if (key === this.previewKey) return;
    this.previewKey = key;
    if (this.ghost) this.ghost.object.visible = false;
    const { x, z } = center(hex);
    this.tileCursor.position.set(x, this.height(hex) + 0.02, z);
    this.tileCursor.material.color.set('#c4d9ff');
    this.tileCursor.visible = true;
    this.dirty = true;
  }

  showSpellArea(hexes: Hex[]) {
    const key = hexes.map(hexKey).join(';');
    if (key === this.spellKey) return;
    this.spellKey = key;
    this.setMarkers(this.spellMarkers, hexes, 0.052);
    this.setLines(this.spellOutline, areaBoundary(hexes).map(edge => ({
      ...edgeTransform(edge), length: 1.035, y: this.height(edge.hex),
    })), 0.081, 0.075);
  }

  setFog(hexes: Hex[], concealed: Set<string>) {
    this.concealed = concealed;
    const now = performance.now();
    const waiting = new Set([...this.drops].filter(drop => now < drop.starts).map(drop => drop.group));
    for (const [id, group] of this.roots) {
      const visible = !concealed.has(id) && !waiting.has(group);
      if (group.visible !== visible) {
        group.visible = visible;
        this.shadowDirty = this.dirty = true;
      }
    }
    if (this.fog.set(hexes, this.reducedMotion.matches)) this.dirty = true;
  }

  showRange(hexes: Hex[]) {
    this.setMarkers(this.rangeMarkers, hexes, 0.017);
    this.setLines(this.rangeOutline, areaBoundary(hexes).map(edge => ({
      ...edgeTransform(edge), length: 1.035, y: this.height(edge.hex),
    })), 0.048, 0.046);
    this.showRoute([]);
  }

  showRoute(path: Hex[], movement: Movement = {}) {
    const key = path.length ? `${movement.triangle ?? ''}|${path.map(hexKey).join(';')}` : '';
    if (key === this.routeKey) return;
    this.routeKey = key;
    const points = path.map(hex => ({ ...footprintCenter(hex, movement), y: this.height(hex) }));
    this.setLines(this.routeLine, points.slice(1).map(({ x, z }, i) => {
      const a = points[i];
      return { x: (x + a.x) / 2, z: (z + a.z) / 2,
        yaw: Math.atan2(a.z - z, x - a.x), length: Math.hypot(x - a.x, z - a.z),
        y: (a.y + points[i + 1].y) / 2, rise: points[i + 1].y - a.y };
    }), 0.08, 0.075);
    this.setMarkers(this.routeDots, path.slice(-1), 0.086, movement);
  }

  private setLines(markers: InstancedMesh, lines: { x: number; z: number; yaw: number; length: number; y?: number; rise?: number }[], y: number, width: number) {
    if (!lines.length && !markers.count) return;
    const matrix = new Matrix4();
    const scale = new Vector3();
    for (const [index, { x, z, yaw, length, y: base = 0, rise = 0 }] of lines.entries()) {
      if (rise) {
        const direction = new Vector3(Math.cos(yaw) * length, rise, -Math.sin(yaw) * length);
        matrix.makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), direction.normalize()));
      } else matrix.makeRotationY(yaw);
      matrix.scale(scale.set(Math.hypot(rise, length), 1, width)).setPosition(x, y + base, z);
      markers.setMatrixAt(index, matrix);
    }
    markers.count = lines.length;
    markers.instanceMatrix.needsUpdate = true;
    this.dirty = true;
  }

  private setMarkers(markers: InstancedMesh, hexes: Hex[], y: number, movement: Movement = {}) {
    if (!hexes.length && markers.count === 0) return;
    const matrix = new Matrix4();
    markers.count = hexes.length;
    for (const [index, hex] of hexes.entries()) {
      const { x, z } = footprintCenter(hex, movement);
      markers.setMatrixAt(index, matrix.makeTranslation(x, y + this.height(hex), z));
    }
    markers.instanceMatrix.needsUpdate = true;
    this.dirty = true;
  }

  preview(placement: Placement, model: ModelId, rotation: number, valid: boolean, tileOnly: boolean) {
    const key = `${placementKey(placement)}:${model}:${rotation}:${valid}:${tileOnly}`;
    if (key === this.previewKey) return;
    this.previewKey = key;
    if (this.ghost) this.ghost.object.visible = false;
    this.tileCursor.visible = tileOnly && placement.kind === 'hex';
    const color = valid ? highlight : '#d3948c';
    if (this.tileCursor.visible && placement.kind === 'hex') {
      const { x, z } = center(placement.hex);
      this.tileCursor.position.set(x, this.height(placement.hex) + 0.011, z);
      this.tileCursor.material.color.set(color);
    } else {
      if (!this.ghost || this.ghost.model !== model) {
        if (this.ghost) {
          this.scene.remove(this.ghost.object);
        }
        const object = this.createPiece(model);
        object.traverse(child => {
          if (child instanceof Mesh) child.material = this.ghostMaterial;
        });
        this.ghost = { model, object };
        this.scene.add(object);
      }
      this.ghostMaterial.color.set(color);
      this.transformPiece(this.ghost.object, placement, model, rotation);
      this.ghost.object.position.y += 0.014;
      this.ghost.object.visible = true;
    }
    this.dirty = true;
  }

  animateMove(piece: Piece, path: Hex[], stationary: Iterable<Piece>, complete: () => void, traversal: 'walk' | 'climb' | 'jump' = 'walk') {
    const group = this.roots.get(piece.id)!;
    const movement = movementFor(piece.model, piece.rotation);
    const points = path.map(hex => {
      const { x, z } = footprintCenter(hex, movement);
      return new Vector3(x, this.height(hex), z);
    });
    if (this.reducedMotion.matches) {
      group.position.copy(points[points.length - 1]);
      group.updateMatrixWorld(true);
      this.shadowDirty = true;
      this.dirty = true;
      complete();
      return;
    }
    const flight = Boolean(movement.flight && traversal === 'walk');
    const gateways = new Set<string>();
    let altitude = 1.35 + Math.max(...points.map(point => point.y));
    const bounds = new Box3();
    for (const other of stationary) {
      if (other.id === piece.id) continue;
      if (other.model === 'arch' || other.model === 'gate') gateways.add(placementKey(other.placement));
      if (flight) {
        const obstacle = this.roots.get(other.id)!;
        altitude = Math.max(altitude, bounds.setFromObject(obstacle).max.y + 0.25);
      }
    }
    const segments = points.slice(1).map((to, index) => {
      const from = points[index];
      const endpoint = index === 0 || index === points.length - 2;
      const target = footprint(path[index + 1], movement);
      const throughArch = traversal !== 'jump' && !flight && footprint(path[index], movement).some((cell, part) =>
        gateways.has(placementKey({ kind: 'edge', edge: edgeBetween(cell, target[part]) })));
      return { from, to, height: flight ? altitude : traversal === 'jump' ? 1.25 : throughArch ? 0.055 : 0.25,
        climb: !flight && traversal !== 'jump' && from.y !== to.y && !this.layout.stairs?.has(placementKey({
          kind: 'edge', edge: edgeBetween(path[index], path[index + 1]),
        })),
        duration: traversal === 'jump' ? 510 : flight ? (endpoint ? 315 : 155) : from.y !== to.y ? 430 : 225 };
    });
    this.hops.add({ group, started: performance.now(), segments, flight, complete });
    this.dirty = true;
  }

  private ripple(to: Vector3, time: number) {
    const material = new MeshBasicMaterial({ color: highlight, transparent: true, depthWrite: false });
    const ring = new Mesh(this.ringGeometry, material);
    ring.position.set(to.x, to.y + 0.014, to.z);
    ring.rotation.x = -Math.PI / 2;
    this.scene.add(ring);
    this.rings.set(ring, time);
  }

  private frame(time: number) {
    this.controls.update();
    if (this.fog.tick(time, this.reducedMotion.matches)) this.dirty = true;
    if (this.trajectoryEnds && time >= this.trajectoryEnds) this.clearTrajectory();
    if (!this.dirty && this.hops.size === 0 && this.rings.size === 0 && this.drops.size === 0 && !this.poses.size) return;
    for (const [id, pose] of this.poses) {
      const t = MathUtils.clamp((time - pose.started) / 380, 0, 1);
      const lean = t === 1 ? 0 : Math.sin(t * Math.PI) * pose.strength;
      const fallen = this.fallen.has(id);
      pose.body.rotation.set(pose.z * lean, 0, (fallen ? -1.32 : 0) - pose.x * lean);
      pose.body.position.set(pose.x * lean * 0.45, fallen ? 0.19 : 0, pose.z * lean * 0.45);
      this.shadowDirty = true;
      if (t === 1) this.poses.delete(id);
    }
    for (const drop of this.drops) {
      if (time < drop.starts) continue;
      const t = Math.min((time - drop.starts) / drop.duration, 1);
      this.shadowDirty = true;
      const id = this.rootIds.get(drop.group);
      drop.group.visible = !id || !this.concealed.has(id);
      drop.fade?.materials.forEach((material, original) => {
        material.opacity = original.opacity * MathUtils.smoothstep(t, 0, 0.78);
      });
      const fall = Math.min(t / 0.82, 1);
      const bounce = t > 0.82 ? Math.sin(Math.PI * (t - 0.82) / 0.18) * 0.055 : 0;
      drop.group.position.y = drop.ground + drop.height * (1 - fall * fall) + bounce;
      if (t < 1) continue;
      drop.group.position.y = drop.ground;
      drop.fade?.restore();
      drop.group.updateMatrixWorld(true);
      this.drops.delete(drop);
      drop.complete?.();
    }
    for (const hop of this.hops) {
      this.shadowDirty = true;
      let elapsed = Math.max(0, time - hop.started);
      const segment = hop.segments.find(step => {
        if (elapsed < step.duration) return true;
        elapsed -= step.duration;
        return false;
      });
      if (segment) {
        const t = elapsed / segment.duration;
        const liftoff = !hop.flight || segment === hop.segments[0];
        const landing = !hop.flight || segment === hop.segments[hop.segments.length - 1];
        const travel = hop.flight ? MathUtils.inverseLerp(liftoff ? 0.24 : 0, landing ? 0.75 : 1,
          MathUtils.clamp(t, liftoff ? 0.24 : 0, landing ? 0.75 : 1)) : MathUtils.smoothstep(t, 0.24, 0.75);
        hop.group.position.copy(segment.from).lerp(segment.to, travel);
        const lift = (liftoff ? MathUtils.smoothstep(t, 0, 0.24) : 1) *
          (landing ? 1 - MathUtils.smoothstep(t, 0.75, 0.9) : 1);
        if (segment.climb) {
          const vertical = MathUtils.smoothstep(t, 0.23, 0.76);
          const across = 0.48 * MathUtils.smoothstep(t, 0.01, 0.23) + 0.52 * MathUtils.smoothstep(t, 0.75, 0.99);
          hop.group.position.copy(segment.from).lerp(segment.to, across);
          hop.group.position.y = MathUtils.lerp(segment.from.y, segment.to.y, vertical);
        } else if (hop.flight) {
          hop.group.position.y = MathUtils.lerp(hop.group.position.y, segment.height, lift);
        } else {
          hop.group.position.y += segment.height * lift;
        }
        if (landing && t > 0.9) hop.group.position.y += 0.044 * Math.sin(Math.PI * (t - 0.9) / 0.1);
        hop.group.rotation.z = Math.sin(travel * Math.PI) * 0.12;
        continue;
      }
      const to = hop.segments[hop.segments.length - 1].to;
      hop.group.position.copy(to);
      hop.group.rotation.z = 0;
      hop.group.updateMatrixWorld(true);
      this.hops.delete(hop);
      this.ripple(to, time);
      hop.complete();
    }
    for (const [ring, started] of this.rings) {
      const t = (time - started) / 460;
      if (t >= 1) {
        this.scene.remove(ring);
        this.rings.delete(ring);
        ring.material.dispose();
        continue;
      }
      ring.scale.setScalar(0.32 + MathUtils.smoothstep(t, 0, 1) * 0.58);
      ring.material.opacity = 0.69 * (1 - t);
    }
    if (this.shadowDirty) this.renderer.shadowMap.needsUpdate = true;
    this.shadowDirty = false;
    this.composer.render();
    this.dirty = false;
  }
}
