import { cellsFor, difficultTerrain, hexKey, placementKey, radius } from './board.ts';
import type { Edge, Hex, Placement } from './board.ts';
import type { ModelId } from './models/catalog';

export type Floor = 1 | 2;
export type FloorStair = { lower: Hex; upper: Hex };
export type Piece = { id: string; model: ModelId; placement: Placement; rotation: number; floor?: Floor };
export type SceneId = 'courtyard' | 'forest' | 'siege' | 'dungeon';
export type LightLevel = 'bright' | 'dim' | 'dark';
export type LightSource = { hex: Hex; bright: number; dim: number };
export type SceneLayout = {
  name: string; radius: number; terrain: Set<string>; cells: Hex[]; layout: () => Piece[];
  heights?: Map<string, number>; stairs?: Map<string, Edge>;
  water?: Hex[];
  rivers?: Hex[][];
  playable?: ReadonlySet<string>;
  floorElevation?: number;
  upperFloor?: SceneLayout;
  floorStairs?: FloorStair[];
  outdoorsFromRow?: number;
  light?: { background: LightLevel; sources: LightSource[] };
};

export function waterPaths(scene: SceneLayout) {
  return [scene.water ?? [], ...(scene.rivers ?? [])];
}

function onHex(model: ModelId, q: number, r: number, rotation = 0): Omit<Piece, 'id'> {
  return { model, placement: { kind: 'hex', hex: { q, r } }, rotation };
}

function onEdge(model: ModelId, q: number, r: number, side: number): Omit<Piece, 'id'> {
  return { model, placement: { kind: 'edge', edge: { hex: { q, r }, side } }, rotation: 0 };
}

export function startingLayout(): Piece[] {
  return [
    onHex('warrior', -1, 1, 3),
    onHex('mage', -2, 2, 3),
    onHex('ranger', 0, 2, 4),
    onHex('goblin', 1, -2, 0),
    onHex('goblin', 2, -1, 5),
    onHex('ogre', 0, -3, 0),
    onEdge('arch', 0, -1, 1),
    onEdge('highWall', -1, -1, 1),
    onEdge('lowWall', -2, 0, 5),
    onEdge('lowWall', -2, 0, 4),
    onEdge('highWall', 1, -2, 1),
    onEdge('highWall', 2, -2, 2),
    onEdge('lowWall', 2, -2, 1),
    onEdge('lowWall', 3, -3, 2),
    onEdge('lowWall', -2, -1, 4),
    onEdge('highWall', -2, -2, 4),
    onEdge('highWall', -1, -3, 4),
    onEdge('lowWall', 0, -4, 4),
    onEdge('lowWall', 1, -4, 4),
    onHex('column', -2, -1),
    onHex('column', 2, -3),
    onHex('column', -2, 1, 1),
    onHex('crate', 2, 0, 1),
    onHex('barrel', 2, 1),
    onHex('barrel', 1, -4),
    onHex('crate', -3, 0, 5),
    onHex('colossus', -4, 3),
    onHex('winged', 1, 2, 4),
  ].map((piece, index) => ({ ...piece, id: `initial-${index}` }));
}

function forestLayout(): Piece[] {
  return [
    onHex('ranger', -2, 2, 4), onHex('warrior', -1, 2, 3), onHex('winged', 0, 3, 3),
    onHex('goblin', 1, -3, 0), onHex('goblin', 3, -3, 1),
    onHex('pine', -5, 1, 1), onHex('pine', -5, 2), onHex('pine', -4, 0, 3),
    onHex('pine', -4, 2, 2), onHex('pine', -4, 4, 5), onHex('pine', -3, -2, 1),
    onHex('pine', -3, 0), onHex('pine', -2, -3, 4), onHex('pine', -1, -4),
    onHex('pine', 0, -5, 2), onHex('pine', 2, -6, 1), onHex('pine', 3, -5, 4),
    onHex('pine', 4, -5, 2), onHex('pine', 5, -4, 4), onHex('pine', 5, -2, 1),
    onHex('pine', 4, -1), onHex('pine', 5, 0, 3), onHex('pine', 3, 1, 5),
    onHex('pine', 2, 3), onHex('pine', 1, 4, 3), onHex('pine', -1, 5, 1),
    onHex('logStump', -2, 0, 1), onHex('logStump', 2, -2, 4), onHex('logStump', 1, 3, 2),
    onHex('boulder', -3, 1, 2), onHex('boulder', 2, 1, 4), onHex('boulder', 0, -4),
    onHex('bush', -4, 1, 1), onHex('bush', -1, -3), onHex('bush', 4, -2, 4),
    onHex('bush', 3, 0, 2), onHex('bush', -3, 4, 4), onHex('bush', 0, 4),
    onEdge('fence', 0, -2, 1), onEdge('fence', 0, -2, 0),
    onEdge('fence', 1, -2, 0), onEdge('fence', 2, -2, 0),
    onEdge('fence', 3, -2, 1), onEdge('fence', 3, -1, 1),
  ].map((piece, index) => ({ ...piece, id: `forest-${index}` }));
}

function siegeLayout(): Piece[] {
  return [
    onHex('ranger', -2, 0, 0), onHex('winged', 2, 0, 0), onHex('warrior', 1, -1, 0),
    onHex('goblin', -2, 3, 3), onHex('ogre', 1, 2, 3), onHex('goblin', 3, 2, 3),
    onHex('mage', 0, -3, 0), onHex('crate', -3, -1, 1), onHex('barrel', 2, -2, 0),
    onHex('boulder', -2, 2, 0), onHex('bush', 1, 4, 1),
    onHex('lantern', -4, 0), onHex('lantern', 4, 0), onHex('lantern', 0, 2),
    onEdge('gate', 0, 0, 1), onEdge('gate', 0, 0, 4),
    ...[-4, -3, -2, 1, 2, 3, 4].map(q => onEdge('battlement', q, 0, 1)),
    ...stairEdges.map(({ hex: { q, r }, side }) => onEdge('stairs', q, r, side)),
  ].map((piece, index) => ({ ...piece, id: `siege-${index}` }));
}

const stairEdges: Edge[] = [
  { hex: { q: -2, r: 0 }, side: 4 }, { hex: { q: -2, r: -1 }, side: 4 },
  { hex: { q: 2, r: 0 }, side: 4 }, { hex: { q: 2, r: -1 }, side: 4 },
];

const forestWater = [
  [-3, -3], [-2, -3], [-2, -2], [-1, -2], [-1, -1], [0, -1], [0, 0], [1, 0],
  [1, 1], [1, 2], [1, 3], [0, 4], [0, 5], [-1, 6],
].map(([q, r]) => ({ q, r }));

const dungeonCells = cellsFor(11);
const dungeonWater = [6, 6, 5, 5, 4, 3, 3, 2, 1, 1, 0, 0, -1, -2, -2, -2]
  .map((q, index) => ({ q, r: index - 11 }));

export function lanternSources(pieces: Iterable<Piece>): LightSource[] {
  return [...pieces].flatMap(piece => piece.model === 'lantern' && piece.placement.kind === 'hex'
    ? [{ hex: piece.placement.hex, bright: 10, dim: 20 }] : []);
}

function dungeonLayout(): Piece[] {
  const layout = [
    onHex('mage', -1, 5), onHex('warrior', 0, 5), onHex('ranger', 1, 5), onHex('winged', 0, 3),
    onHex('goblin', -4, -6), onHex('goblin', 4, -6), onHex('goblin', 6, 0),
    onHex('goblin', -3, 0), onHex('ogre', 0, -8), onHex('ogre', 7, -5),
    onEdge('gate', 0, 3, 4), onEdge('gate', 1, 3, 4),
  ];
  const reserved = new Set(layout.map(piece => placementKey(piece.placement)));
  const water = new Set(dungeonWater.map(hexKey));
  for (const cell of dungeonCells) {
    const { q, r } = cell;
    const pattern = Math.abs(q * 31 + r * 17 + q * r * 7);
    if (r <= 3 && [-9, -5, -1, 3].includes(r) && Math.abs(q) <= 7 && q % 4 !== 0 &&
        r - 1 >= -11 && q + r - 1 >= -11) {
      const piece = onEdge('highWall', q, r, 4);
      if (!reserved.has(placementKey(piece.placement))) layout.push(piece);
    }
    if (r <= 1 && [-6, -2, 3, 7].includes(q) && r % 4 !== 0 && q + r >= -10) {
      layout.push(onEdge('highWall', q, r, 3));
    }
    if (water.has(hexKey(cell)) || reserved.has(placementKey({ kind: 'hex', hex: cell }))) continue;
    if (r > 3 && Math.abs(q) > 1 && pattern % 5 < 3) {
      layout.push(onHex(pattern % 6 < 4 ? 'pine' : pattern % 2 ? 'bush' : 'boulder', q, r, pattern % 6));
    } else if (r <= 3) {
      if (q % 4 === 1 && r % 3 === 0) layout.push(onHex('lantern', q, r));
      else if (pattern % 7 < 2) layout.push(onHex((['column', 'barrel', 'crate', 'boulder'] as const)[pattern % 4], q, r, pattern % 6));
    }
  }
  return layout.map((piece, index) => ({ ...piece, id: `dungeon-${index}` }));
}

export const floorStairCost = 15;
const upperElevation = 15;
const dungeonStairs: FloorStair[] = [{ lower: { q: 0, r: 4 }, upper: { q: 0, r: 2 } }];
const upperCells = cellsFor(4).filter(({ q, r }) => q >= -3 && q <= 3 && r >= -2 && r <= 2);

function dungeonUpperLayout(): Piece[] {
  return [
    onHex('goblin', 2, -1, 4), onHex('lantern', -1, 0), onHex('lantern', 2, 1),
    onHex('barrel', -3, 0), onHex('crate', 1, -2),
    ...[-2, -1, 1, 2].map(q => onEdge('battlement', q, 2, 1)),
    ...[-2, -1, 0, 1, 2].map(q => onEdge('lowWall', q, -2, 4)),
  ].map((piece, index) => ({ ...piece, floor: 2, id: `gallery-${index}` }));
}

export const scenes: Record<SceneId, SceneLayout> = {
  courtyard: {
    name: 'Каменный двор', radius, terrain: difficultTerrain,
    cells: cellsFor(radius), layout: startingLayout,
  },
  forest: {
    name: 'Лесная поляна', radius: 6,
    terrain: new Set(['-2,1', '-1,1', '-1,0', '1,-1', '2,-1', '3,-1', ...forestWater.map(hexKey)]),
    cells: cellsFor(6), layout: forestLayout, water: forestWater,
  },
  siege: {
    name: 'Штурм крепости', radius: 5, cells: cellsFor(5), layout: siegeLayout,
    terrain: new Set(['-2,2', '-1,2', '1,3', '2,3']),
    heights: new Map([
      ...[-4, -3, -2, -1, 1, 2, 3, 4].map(q => [hexKey({ q, r: 0 }), 10] as const),
      ['-2,-1', 5], ['2,-1', 5],
    ]),
    stairs: new Map(stairEdges.map(edge => [placementKey({ kind: 'edge', edge }), edge])),
    light: { background: 'dark', sources: lanternSources(siegeLayout()) },
  },
  dungeon: {
    name: 'Подземелье', radius: 11, cells: dungeonCells, layout: dungeonLayout, water: dungeonWater,
    outdoorsFromRow: 4,
    terrain: new Set(dungeonWater.map(hexKey)), light: { background: 'dark', sources: lanternSources(dungeonLayout()) },
    floorStairs: dungeonStairs,
    upperFloor: {
      name: 'Подземелье', radius: 4, cells: upperCells, playable: new Set(upperCells.map(hexKey)),
      floorElevation: upperElevation, heights: new Map(upperCells.map(cell => [hexKey(cell), upperElevation])),
      terrain: new Set(), layout: dungeonUpperLayout, light: { background: 'dim', sources: lanternSources(dungeonUpperLayout()) },
      floorStairs: dungeonStairs,
    },
  },
};

export function lightAt(scene: SceneLayout, hex: Hex): LightLevel {
  if (scene.outdoorsFromRow !== undefined && hex.r >= scene.outdoorsFromRow) return 'bright';
  const level = scene.light;
  if (!level || level.background === 'bright') return 'bright';
  let lit = level.background;
  for (const source of level.sources) {
    const q = hex.q - source.hex.q;
    const r = hex.r - source.hex.r;
    const distance = 5 * Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    if (distance <= source.bright) return 'bright';
    if (distance <= source.dim) lit = 'dim';
  }
  return lit;
}
