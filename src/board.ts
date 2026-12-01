export type Hex = { q: number; r: number };
export type Edge = { hex: Hex; side: number };
export type Point = { x: number; z: number };
export type Placement = { kind: 'hex'; hex: Hex } | { kind: 'edge'; edge: Edge };

export const radius = 4;
export const tileSize = 1;
export const baseRadius = 0.47;
export const feetPerHex = 5;
export const risePerFoot = 0.235;
export const movementFeet = 30;
export const difficultTerrain = new Set(['0,1', '1,0', '1,1']);
const root3 = Math.sqrt(3);
const directions = [
  { q: 1, r: 0 }, { q: 0, r: 1 }, { q: -1, r: 1 },
  { q: -1, r: 0 }, { q: 0, r: -1 }, { q: 1, r: -1 },
];

export function onBoard({ q, r }: Hex, size = radius): boolean {
  return Number.isInteger(q) && Number.isInteger(r) &&
    Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= size;
}

export function cellsFor(size: number): Hex[] {
  return Array.from({ length: 2 * size + 1 }, (_, q) =>
    Array.from({ length: 2 * size + 1 }, (_, r) => ({ q: q - size, r: r - size })),
  ).flat().filter(hex => onBoard(hex, size));
}

export const cells = cellsFor(radius);

export function center({ q, r }: Hex): Point {
  return { x: tileSize * root3 * (q + r / 2), z: tileSize * 1.5 * r };
}

export function nearestHex({ x, z }: Point): Hex {
  const q = (x / root3 - z / 3) / tileSize;
  const r = (2 * z / 3) / tileSize;
  const s = -q - r;
  let roundedQ = Math.round(q);
  let roundedR = Math.round(r);
  const roundedS = Math.round(s);
  const dq = Math.abs(q - roundedQ);
  const dr = Math.abs(r - roundedR);
  const ds = Math.abs(s - roundedS);
  if (dq > dr && dq > ds) roundedQ = -roundedR - roundedS;
  else if (dr > ds) roundedR = -roundedQ - roundedS;
  return { q: roundedQ || 0, r: roundedR || 0 };
}

export function neighbor({ hex, side }: Edge): Hex {
  const direction = directions[side];
  return { q: hex.q + direction.q, r: hex.r + direction.r };
}

export function edgeBetween(hex: Hex, next: Hex): Edge {
  const side = directions.findIndex(({ q, r }) => q === next.q - hex.q && r === next.r - hex.r);
  if (side === -1) throw new RangeError('Edge requires neighboring hexes');
  return { hex, side };
}

export function edgeTransform(edge: Edge) {
  const a = center(edge.hex);
  const b = center(neighbor(edge));
  return {
    x: (a.x + b.x) / 2,
    z: (a.z + b.z) / 2,
    yaw: Math.PI / 2 - edge.side * Math.PI / 3,
  };
}

export function hexKey({ q, r }: Hex): string {
  return `${q},${r}`;
}

export type Movement = { flight?: boolean; triangle?: number };
export type Route = { path: Hex[]; cost: number };

export function footprint(hex: Hex, movement: Movement): Hex[] {
  if (movement.triangle === undefined) return [hex];
  const side = (6 - movement.triangle % 6) % 6;
  return [hex, neighbor({ hex, side }), neighbor({ hex, side: (side + 1) % 6 })];
}

export function footprintCenter(hex: Hex, movement: Movement): Point {
  const positions = footprint(hex, movement).map(center);
  return positions.reduce((sum, point) => ({
    x: sum.x + point.x / positions.length, z: sum.z + point.z / positions.length,
  }), { x: 0, z: 0 });
}

export function internalEdges(hexes: Hex[]): Edge[] {
  // The only multi-cell footprint is a triangle of mutually adjacent hexes.
  return hexes.flatMap((hex, index) => hexes.slice(index + 1).map(next => edgeBetween(hex, next)));
}

export function areaBoundary(hexes: Hex[]): Edge[] {
  const area = new Set(hexes.map(hexKey));
  return hexes.flatMap(hex => directions.map((_, side) => ({ hex, side }))
    .filter(edge => !area.has(hexKey(neighbor(edge)))));
}

export type MovementBoard = {
  occupied: Set<string>; walls: Set<string>; radius?: number;
  playable?: ReadonlySet<string>;
  allowStep?: (from: Hex, to: Hex) => boolean;
  heights?: ReadonlyMap<string, number>; stairs?: Pick<ReadonlySet<string>, 'has'>;
};

export function isPlayable(hex: Hex, size: number, cells?: ReadonlySet<string>) {
  return onBoard(hex, size) && (!cells || cells.has(hexKey(hex)));
}

export function heightAt(hex: Hex, heights?: ReadonlyMap<string, number>) {
  return heights?.get(hexKey(hex)) ?? 0;
}

export function hexTrail(a: Hex, b: Hex): Hex[] {
  const steps = Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));
  if (!steps) return [a];
  const start = center(a);
  const end = center(b);
  return [a, ...Array.from({ length: steps }, (_, index) => {
    const t = (index + 1) / steps;
    return nearestHex({ x: start.x + (end.x - start.x) * t + 0.00001,
      z: start.z + (end.z - start.z) * t + 0.00002 });
  })];
}

export function canStand(hexes: Hex[], board: MovementBoard): boolean {
  return hexes.every(hex => isPlayable(hex, board.radius ?? radius, board.playable) && !board.occupied.has(hexKey(hex))) &&
    hexes.every(hex => heightAt(hex, board.heights) === heightAt(hexes[0], board.heights)) &&
    internalEdges(hexes).every(edge => !board.walls.has(placementKey({ kind: 'edge', edge })));
}

export function movementRange(
  origin: Hex, board: MovementBoard, movement: Movement = {}, terrain: ReadonlySet<string> = difficultTerrain,
  budget = movementFeet, climbing = false, crawling = false,
) {
  const routes = new Map<string, Route>();
  if (!isPlayable(origin, board.radius ?? radius, board.playable)) return routes;
  const start = hexKey(origin);
  const pending = new Map<string, Route>([[start, { path: [origin], cost: 0 }]]);
  const visited = new Set<string>();
  while (pending.size) {
    const [key, { path, cost }] = [...pending].reduce((best, entry) =>
      entry[1].cost < best[1].cost ? entry : best);
    pending.delete(key);
    visited.add(key);
    const from = path[path.length - 1];
    const oldCells = footprint(from, movement);
    if (key !== start && canStand(oldCells, board)) routes.set(key, { path, cost });
    for (let side = 0; side < directions.length; side++) {
      const to = neighbor({ hex: from, side });
      const target = hexKey(to);
      if (!isPlayable(to, board.radius ?? radius, board.playable) || visited.has(target) || board.allowStep?.(from, to) === false) continue;
      const newCells = footprint(to, movement);
      if (!movement.flight && (!canStand(newCells, board) || oldCells.some(hex =>
        board.walls.has(placementKey({ kind: 'edge', edge: { hex, side } }))))) continue;
      const difficult = !movement.flight && newCells.some(hex =>
        terrain.has(hexKey(hex)) && !oldCells.some(old => hexKey(old) === hexKey(hex)));
      const rise = Math.abs(heightAt(to, board.heights) - heightAt(from, board.heights));
      const needsClimb = !movement.flight && rise > 0 && !oldCells.every((hex, index) =>
        board.stairs?.has(placementKey({ kind: 'edge', edge: edgeBetween(hex, newCells[index]) })));
      if (needsClimb && (!climbing || rise > 10)) continue;
      const nextCost = cost + feetPerHex * (1 + Number(difficult) + Number(crawling)) + (needsClimb ? rise * 2 : 0);
      if (nextCost <= budget && nextCost < (pending.get(target)?.cost ?? Infinity)) {
        pending.set(target, { path: [...path, to], cost: nextCost });
      }
    }
  }
  return routes;
}

export function jumpRange(origin: Hex, board: MovementBoard, movement: Movement, budget: number,
  horizontal: number, vertical: number): Map<string, Route> {
  const routes = new Map<string, Route>();
  const oldHeight = heightAt(origin, board.heights);
  for (const to of cellsFor(board.radius ?? radius)) {
    const trail = hexTrail(origin, to);
    const distance = (trail.length - 1) * feetPerHex;
    const rise = heightAt(to, board.heights) - oldHeight;
    if (!distance || distance > horizontal || distance > budget || rise > vertical || rise < -10 ||
      !canStand(footprint(to, movement), board)) continue;
    const clear = trail.slice(1).every((hex, index) => {
      if (board.allowStep?.(trail[index], hex) === false) return false;
      const from = footprint(trail[index], movement);
      return footprint(hex, movement).every((part, cell) => !board.walls.has(
        placementKey({ kind: 'edge', edge: edgeBetween(from[cell], part) })));
    });
    if (clear && trail.slice(1, -1).every(hex => heightAt(hex, board.heights) <=
      Math.max(oldHeight, heightAt(to, board.heights)) + vertical)) {
      routes.set(hexKey(to), { path: [origin, to], cost: distance });
    }
  }
  return routes;
}

export function placementKey(placement: Placement): string {
  if (placement.kind === 'hex') return hexKey(placement.hex);
  const { edge } = placement;
  return [hexKey(edge.hex), hexKey(neighbor(edge))].sort().join('|');
}

const edgeCache = new Map<number, (ReturnType<typeof edgeTransform> & { edge: Edge })[]>();

export function edgeAt(point: Point, size = radius): Edge | undefined {
  let edges = edgeCache.get(size);
  if (!edges) {
    edges = [...new Map(cellsFor(size).flatMap(hex => directions.map((_, side) => {
      const edge = { hex, side };
      return [placementKey({ kind: 'edge', edge }), { edge, ...edgeTransform(edge) }] as const;
    }))).values()];
    edgeCache.set(size, edges);
  }
  let closest: Edge | undefined;
  let distance = Infinity;
  for (const { edge, x, z, yaw } of edges) {
    const dx = point.x - x;
    const dz = point.z - z;
    const along = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const across = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    if (Math.abs(along) <= 0.5 && Math.abs(across) <= 0.22 && Math.abs(across) < distance) {
      closest = edge;
      distance = Math.abs(across);
    }
  }
  if (!closest) return;
  const adjacent = neighbor(closest);
  if (onBoard(adjacent, size) && hexKey(nearestHex(point)) === hexKey(adjacent)) {
    return { hex: adjacent, side: (closest.side + 3) % 6 };
  }
  return closest;
}

export function canPlace(
  placement: Placement,
  occupied: Iterable<Placement>,
  size = radius,
): boolean {
  if (placement.kind === 'hex' && !onBoard(placement.hex, size)) return false;
  if (placement.kind === 'edge') {
    const { hex, side } = placement.edge;
    if (!onBoard(hex, size) || !Number.isInteger(side) || side < 0 || side >= 6) return false;
  }
  const key = placementKey(placement);
  for (const other of occupied) {
    if (placementKey(other) === key) return false;
  }
  return true;
}
