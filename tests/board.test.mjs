import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areaBoundary, canPlace, canStand, cells, cellsFor, center, edgeAt, edgeBetween, edgeTransform,
  footprint, feetPerHex, heightAt, hexKey, jumpRange, movementFeet, movementRange, nearestHex, neighbor, onBoard, placementKey,
} from '../.test-dist/board.js';
import { lightAt, scenes, startingLayout } from '../.test-dist/layout.js';
import { riverTiles } from '../.test-dist/river.js';

test('river tiles connect the same edge from both sides in both scenes', () => {
  const sockets = { riverStraight: [0, 3], riverBend: [0, 2], riverTightBend: [0, 1], riverEnd: [0] };
  for (const scene of [scenes.forest, scenes.dungeon]) {
    const tiles = riverTiles(scene.water, scene.radius);
    assert.equal(tiles.size, scene.water.length);
    assert.ok([...tiles.values()].some(({ model }) => model === 'riverStraight'));
    assert.ok([...tiles.values()].some(({ model }) => model === 'riverBend'));
    for (const [index, cell] of scene.water.entries()) {
      const { model, rotation } = tiles.get(hexKey(cell));
      const open = sockets[model].map(side => (rotation + side) % 6);
      const adjacent = [scene.water[index - 1], scene.water[index + 1]].filter(Boolean);
      for (const side of open) {
        const other = neighbor({ hex: cell, side });
        assert.ok(!onBoard(other, scene.radius) || adjacent.some(hex => hexKey(other) === hexKey(hex)));
      }
      for (const hex of adjacent) {
        assert.ok(open.includes(edgeBetween(cell, hex).side));
      }
    }
  }
});

test('a custom river can make a tight bend and terminate on the board', () => {
  const path = [{ q: 1, r: 0 }, { q: 0, r: 0 }, { q: 0, r: 1 }];
  const tiles = riverTiles(path, 4);
  assert.deepEqual(tiles.get('0,0'), { model: 'riverTightBend', rotation: 0 });
  assert.equal(tiles.get('1,0').model, 'riverEnd');
  assert.equal(tiles.get('0,1').model, 'riverEnd');
});

test('dungeon has distinct placements, a continuous stream and a sunlit exit', () => {
  const dungeon = scenes.dungeon;
  const pieces = dungeon.layout();
  assert.equal(dungeon.cells.length, 397);
  assert.ok(pieces.length >= 200);
  assert.ok(dungeon.light.sources.length > 8);
  assert.equal(new Set(pieces.map(piece => placementKey(piece.placement))).size, pieces.length);
  for (const [index, cell] of dungeon.water.entries()) {
    assert.ok(onBoard(cell, dungeon.radius));
    if (index) assert.doesNotThrow(() => edgeBetween(dungeon.water[index - 1], cell));
  }
  assert.equal(lightAt(dungeon, { q: 0, r: 5 }), 'bright');
});

test('the upper gallery has reachable stairs and routes stay inside its floor plan', () => {
  const dungeon = scenes.dungeon;
  const gallery = dungeon.upperFloor;
  const { lower, upper } = dungeon.floorStairs[0];
  assert.ok(dungeon.cells.some(cell => hexKey(cell) === hexKey(lower)));
  assert.ok(gallery.playable.has(hexKey(upper)));
  assert.equal(heightAt(lower, dungeon.heights), 0);
  assert.equal(heightAt(upper, gallery.heights), 15);
  const board = { ...gallery, occupied: new Set(), walls: new Set() };
  const routes = movementRange(upper, board, {}, gallery.terrain, 30);
  assert.equal(routes.get('0,1').cost, 5);
  assert.ok(!routes.has('0,3'));
  assert.ok([...routes.keys()].every(key => gallery.playable.has(key)));
  const jumps = jumpRange(upper, board, {}, 30, 15, 5);
  assert.ok([...jumps.keys()].every(key => gallery.playable.has(key)));
});

test('crawling adds to difficult terrain and fear restrictions apply to paths and jumps', () => {
  const from = { q: 0, r: 0 };
  const board = { occupied: new Set(), walls: new Set(), allowStep: (from, to) => to.q <= from.q };
  const routes = movementRange(from, board, {}, new Set(['-1,0']), 30, false, true);
  assert.equal(routes.get('-1,0').cost, 15);
  assert.equal(routes.has('1,0'), false);
  assert.equal(jumpRange(from, board, {}, 30, 15, 5).has('1,0'), false);
});

test('all 61 cell centers and points inside them snap to their axial coordinates', () => {
  assert.equal(cells.length, 61);
  for (const hex of cells) {
    const point = center(hex);
    assert.deepEqual(nearestHex(point), hex);
    assert.deepEqual(nearestHex({ x: point.x - 0.4, z: point.z + 0.35 }), hex);
  }
  assert.equal(onBoard(nearestHex({ x: 25, z: 0 })), false);
});

test('shared edges have one key and either adjacent hex can anchor placement', () => {
  const origin = { q: 0, r: 0 };
  for (let side = 0; side < 6; side++) {
    const edge = { hex: origin, side };
    const opposite = { hex: neighbor(edge), side: (side + 3) % 6 };
    const placement = { kind: 'edge', edge };
    assert.equal(placementKey(placement), placementKey({ kind: 'edge', edge: opposite }));
    const midpoint = edgeTransform(edge);
    assert.equal(placementKey({ kind: 'edge', edge: edgeAt(midpoint) }), placementKey(placement));
    for (const current of [edge, opposite]) {
      const { x, z } = center(current.hex);
      assert.deepEqual(edgeAt({ x: (x + 7 * midpoint.x) / 8, z: (z + 7 * midpoint.z) / 8 }), current);
    }
    assert.equal(canPlace({ kind: 'edge', edge: opposite }, [placement]), false);
  }
});

test('outer edges snap on both sides, while points away from edges do not', () => {
  const edge = { hex: { q: 4, r: 0 }, side: 0 };
  const { x, z } = edgeTransform(edge);
  assert.deepEqual(edgeAt({ x: x + 0.12, z }), edge);
  assert.deepEqual(edgeAt({ x: x - 0.12, z }), edge);
  assert.equal(edgeAt({ x: x + 0.4, z }), undefined);
  assert.equal(edgeAt(center({ q: 4, r: 0 })), undefined);
  assert.equal(canPlace({ kind: 'edge', edge }, []), true);
  assert.equal(canPlace({ kind: 'edge', edge: { hex: neighbor(edge), side: 3 } }, []), false);
});

test('initial pieces occupy distinct valid cells or edges', () => {
  const placements = [];
  for (const { placement } of startingLayout()) {
    assert.equal(canPlace(placement, placements), true);
    placements.push(placement);
    assert.equal(canPlace(placement, placements), false);
  }
  assert.equal(canPlace({ kind: 'hex', hex: { q: -5, r: 0 } }, []), false);
});

const noTerrain = new Set();
const movementBoard = (occupied = [], walls = []) => ({
  occupied: new Set(occupied.map(hexKey)),
  walls: new Set(walls.map(edge => placementKey({ kind: 'edge', edge }))),
});

test('a move covers up to six adjacent cells and never leaves the board', () => {
  const origin = { q: -4, r: 0 };
  const routes = movementRange(origin, movementBoard(), {}, noTerrain);
  const sixSteps = routes.get('2,0').path;
  assert.equal((sixSteps.length - 1) * feetPerHex, movementFeet);
  assert.equal(routes.has('3,0'), false);
  assert.equal(routes.has('-4,0'), false);
  for (const { path } of routes.values()) {
    assert(path.every(hex => onBoard(hex)));
    for (let index = 1; index < path.length; index++) {
      const { q, r } = path[index];
      const previous = path[index - 1];
      assert.equal(Math.max(Math.abs(q - previous.q), Math.abs(r - previous.r),
        Math.abs(q + r - previous.q - previous.r)), 1);
    }
  }
});

test('occupied cells require a detour and can put a nearby target out of reach', () => {
  const origin = { q: -4, r: 0 };
  const routes = movementRange(origin, movementBoard([{ q: -3, r: 0 }]), {}, noTerrain);
  assert.equal(routes.has('-3,0'), false);
  assert.equal(routes.get('-2,0').path.length, 4);
  assert.equal(routes.has('2,0'), false);
});

test('a solid wall requires a detour while an open edge remains a one-step passage', () => {
  const origin = { q: 0, r: 0 };
  const wall = { hex: { q: 1, r: 0 }, side: 3 };
  const blocked = movementRange(origin, movementBoard([], [wall]), {}, noTerrain);
  assert.equal(blocked.get('1,0').cost, 10);
  assert.notDeepEqual(blocked.get('1,0').path[1], wall.hex);
  assert.equal(movementRange(origin, movementBoard(), {}, noTerrain).get('1,0').cost, 5);
  const enclosed = Array.from({ length: 6 }, (_, side) => ({ hex: origin, side }));
  assert.equal(movementRange(origin, movementBoard([], enclosed), {}, noTerrain).size, 0);
});

test('rough terrain consumes budget and the shortest route in feet can take extra steps', () => {
  const origin = { q: 0, r: 0 };
  const rough = new Set(['1,0', '2,0', '3,0']);
  const routes = movementRange(origin, movementBoard(), {}, rough);
  assert.equal(routes.get('1,0').cost, 10);
  const detour = routes.get('4,0');
  assert.equal(detour.cost, 25);
  assert.equal(detour.path.length, 6);
  assert(detour.path.every(hex => !rough.has(hexKey(hex))));
  const start = { q: -4, r: 0 };
  assert.equal(movementRange(start, movementBoard(), {}, new Set(['2,0'])).has('2,0'), false);
});

test('the large footprint must fit at every step and during rotation', () => {
  const origin = { q: 0, r: 0 };
  const target = { q: 1, r: 0 };
  const triangle = { triangle: 0 };
  assert.deepEqual(footprint(origin, triangle), [origin, { q: 1, r: 0 }, { q: 0, r: 1 }]);
  const obstacle = { q: 2, r: 0 };
  assert.equal(movementRange(origin, movementBoard([obstacle]), triangle, noTerrain).has('1,0'), false);
  const floor = movementBoard([], [edgeBetween({ q: 0, r: 1 }, { q: 1, r: 1 })]);
  assert(canStand(footprint(target, triangle), floor));
  assert((movementRange(origin, floor, triangle, noTerrain).get('1,0')?.cost ?? Infinity) > 5);
  assert.equal(canStand(footprint({ q: 4, r: 0 }, triangle), movementBoard()), false);
  assert.equal(canStand(footprint(origin, { triangle: 1 }), movementBoard([{ q: 1, r: -1 }])), false);
  assert.equal(movementRange(origin, movementBoard(), triangle, new Set(['2,0'])).get('1,0').cost, 10);
});

test('a flyer can cross occupied cells, walls and rough terrain but needs a free landing hex', () => {
  const origin = { q: 0, r: 0 };
  const obstacle = { q: 1, r: 0 };
  const walls = Array.from({ length: 6 }, (_, side) => ({ hex: origin, side }));
  const routes = movementRange(origin, movementBoard([obstacle], walls), { flight: true }, new Set(['2,0']));
  assert.equal(routes.has('1,0'), false);
  assert.deepEqual(routes.get('2,0'), { path: [origin, obstacle, { q: 2, r: 0 }], cost: 10 });
});

test('range outline omits shared edges and contains the boundary of a hole', () => {
  const origin = { q: 0, r: 0 };
  const ring = Array.from({ length: 6 }, (_, side) => neighbor({ hex: origin, side }));
  assert.equal(areaBoundary([origin, ring[0]]).length, 10);
  assert.equal(areaBoundary(ring).length, 24);
  assert.equal(areaBoundary(ring).filter(edge => hexKey(neighbor(edge)) === '0,0').length, 6);
});

test('forest expansion consistently applies to snapping, placement and movement', () => {
  const forest = scenes.forest;
  assert.equal(forest.cells.length, 127);
  assert.deepEqual(cellsFor(forest.radius), forest.cells);
  const outer = { q: 6, r: 0 };
  const edge = { hex: outer, side: 0 };
  const location = edgeTransform(edge);
  assert.deepEqual(edgeAt(location, forest.radius), edge);
  assert.equal(edgeAt(location), undefined);
  assert.equal(canPlace({ kind: 'hex', hex: outer }, [], forest.radius), true);
  assert.equal(canPlace({ kind: 'hex', hex: outer }, []), false);
  const range = movementRange({ q: 4, r: 0 }, { ...movementBoard(), radius: forest.radius }, {}, forest.terrain);
  assert.equal(range.get('6,0').cost, 10);
  assert.equal(range.has('7,0'), false);
  const occupied = [];
  for (const { placement } of forest.layout()) {
    assert.equal(canPlace(placement, occupied, forest.radius), true);
    occupied.push(placement);
  }
});

test('stairs use normal movement, a vertical wall needs climbing, and flight lands at either height', () => {
  const high = { q: -1, r: 0 };
  const below = { q: -1, r: 1 };
  const siege = scenes.siege;
  const board = { ...movementBoard(), radius: siege.radius, heights: siege.heights, stairs: siege.stairs };
  assert.equal(heightAt(high, siege.heights), 10);
  assert.equal(movementRange(below, board, {}, new Set(), 5).has('-1,0'), false);
  assert.equal(movementRange(below, board, {}, new Set(), 25, true).get('-1,0').cost, 25);
  assert.equal(movementRange(below, board, { flight: true }, new Set(), 5).get('-1,0').cost, 5);
  assert.equal(movementRange({ q: -2, r: -2 }, board, {}, new Set(), 10).get('-2,0').cost, 10);
  assert(!canStand(footprint({ q: -1, r: 0 }, { triangle: 0 }), board));
  assert.deepEqual(new Set(siege.cells.map(hex => lightAt(siege, hex))), new Set(['bright', 'dim', 'dark']));
});

test('jump costs movement, clears an intervening figure and respects the landing and height limits', () => {
  const origin = { q: 0, r: 0 };
  const obstacle = { q: 1, r: 0 };
  const board = { ...movementBoard([obstacle]), heights: new Map([['2,0', 5]]) };
  assert(!jumpRange(origin, board, {}, 30, 8, 3).has('2,0'));
  assert(!jumpRange(origin, board, {}, 30, 16, 3).has('2,0'));
  const routes = jumpRange(origin, board, {}, 30, 16, 6);
  assert.deepEqual(routes.get('2,0'), { path: [origin, { q: 2, r: 0 }], cost: 10 });
  assert(!routes.has('1,0'));
  assert(!jumpRange(origin, board, {}, 5, 16, 6).has('2,0'));
});
