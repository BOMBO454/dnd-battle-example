/// <reference types="vite/client" />
import { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { models } from './catalog';
import type { ModelId } from './catalog';
import { riverModels } from '../river';
import type { RiverModel } from '../river';

type AssetId = ModelId | RiverModel | 'floor' | 'rubble' | 'unitBase' | 'largeBase';
const urls = import.meta.glob<string>('./assets/*.glb', { eager: true, import: 'default', query: '?url' });

export async function loadAssets() {
  const loader = new GLTFLoader();
  const ids = [...Object.keys(models), ...riverModels, 'floor', 'rubble', 'unitBase', 'largeBase'] as AssetId[];
  const entries = await Promise.all(ids.map(async id => {
    const url = urls[`./assets/${id}.glb`];
    if (!url) throw new Error(`Missing model: ${id}.glb`);
    const { scene } = await loader.loadAsync(url);
    return [id, scene] as const;
  }));
  const templates = new Map(entries);
  return (id: AssetId) => {
    const group = new Group();
    group.add(templates.get(id)!.clone(true));
    return group;
  };
}

export type CreateAsset = Awaited<ReturnType<typeof loadAssets>>;
