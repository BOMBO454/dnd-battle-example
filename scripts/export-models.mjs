import { mkdir, writeFile } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { Group, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as miniatures from '../.model-build/models/miniatures.js';
import * as scenery from '../.model-build/models/scenery.js';
import { floorTile } from '../.model-build/models/floor.js';
import * as riverTiles from '../.model-build/models/river-tiles.js';

// GLTFExporter uses the browser's FileReader to read Blobs.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result => {
      this.result = result;
      this.onloadend?.();
    }, error => this.onerror?.(error));
  }
};

const target = new URL('../src/models/assets/', import.meta.url);
await mkdir(target, { recursive: true });
const exporter = new GLTFExporter();
const factories = { ...miniatures, ...scenery, ...riverTiles, floor: floorTile, rubble: () => floorTile(true) };

// Scenery has no articulated parts. Keep the shape and palette with one mesh per material.
function batchScenery(source) {
  const partsByMaterial = new Map();
  source.updateMatrixWorld(true);
  source.traverse(part => {
    if (!part.isMesh) return;
    const parts = partsByMaterial.get(part.material) ?? [];
    parts.push(part);
    partsByMaterial.set(part.material, parts);
  });
  const group = new Group();
  for (const [material, parts] of partsByMaterial) {
    const needsNonIndexed = parts.some(part => !part.geometry.index);
    const geometries = parts.map(({ geometry, matrixWorld }) =>
      (needsNonIndexed && geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrixWorld));
    const combined = mergeGeometries(geometries);
    if (!combined) throw new Error('Incompatible scenery geometry');
    group.add(new Mesh(combined, material));
  }
  return group;
}

for (const [name, factory] of Object.entries(factories)) {
  const model = factory();
  const binary = await exporter.parseAsync(Object.hasOwn(scenery, name) ? batchScenery(model) : model, { binary: true });
  await writeFile(new URL(`${name}.glb`, target), new Uint8Array(binary));
}
