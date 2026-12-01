import { edgeBetween, hexKey, neighbor, onBoard } from './board.ts';
import type { Hex } from './board.ts';

export const riverModels = ['riverStraight', 'riverBend', 'riverTightBend', 'riverEnd'] as const;
export type RiverModel = typeof riverModels[number];
export type RiverTile = { model: RiverModel; rotation: number };

export function riverTiles(path: Hex[], radius: number): Map<string, RiverTile> {
  const tiles = new Map<string, RiverTile>();
  for (const [index, hex] of path.entries()) {
    const adjacent = [path[index - 1], path[index + 1]].filter(Boolean);
    if (!adjacent.length) continue;
    const sockets = adjacent.map(other => edgeBetween(hex, other).side);
    if (sockets.length === 1) {
      const opposite = (sockets[0] + 3) % 6;
      if (onBoard(neighbor({ hex, side: opposite }), radius)) {
        tiles.set(hexKey(hex), { model: 'riverEnd', rotation: sockets[0] });
        continue;
      }
      sockets.push(opposite);
    }
    let [start, end] = sockets;
    const offset = (end - start + 6) % 6;
    if (offset > 3) [start, end] = [end, start];
    const model = offset === 3 ? 'riverStraight' : offset === 1 || offset === 5 ? 'riverTightBend' : 'riverBend';
    tiles.set(hexKey(hex), { model, rotation: start });
  }
  return tiles;
}
