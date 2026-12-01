import type { Movement } from '../board';

export type Category = 'hero' | 'enemy' | 'wall' | 'prop' | 'nature';
export type Model = { name: string; category: Category; movement?: 'large' | 'flight' };

export const models = {
  warrior: { name: 'Воин', category: 'hero' },
  mage: { name: 'Маг', category: 'hero' },
  ranger: { name: 'Следопыт', category: 'hero' },
  winged: { name: 'Крылатый дозорный', category: 'hero', movement: 'flight' },
  goblin: { name: 'Гоблин', category: 'enemy' },
  ogre: { name: 'Огр', category: 'enemy' },
  colossus: { name: 'Колосс', category: 'enemy', movement: 'large' },
  lowWall: { name: 'Низкая стена', category: 'wall' },
  highWall: { name: 'Высокая стена', category: 'wall' },
  arch: { name: 'Каменная арка', category: 'wall' },
  fence: { name: 'Деревянный забор', category: 'wall' },
  battlement: { name: 'Парапет с бойницами', category: 'wall' },
  gate: { name: 'Открытые ворота', category: 'wall' },
  stairs: { name: 'Лестница (перепад 5 фт)', category: 'wall' },
  column: { name: 'Колонна', category: 'prop' },
  crate: { name: 'Ящик', category: 'prop' },
  barrel: { name: 'Бочка', category: 'prop' },
  lantern: { name: 'Фонарь на стойке', category: 'prop' },
  pine: { name: 'Сосна', category: 'nature' },
  logStump: { name: 'Пень', category: 'nature' },
  boulder: { name: 'Камни', category: 'nature' },
  bush: { name: 'Куст', category: 'nature' },
} satisfies Record<string, Model>;

export type ModelId = keyof typeof models;

export function movementFor(model: ModelId, rotation: number): Movement {
  const trait = (models[model] as Model).movement;
  if (trait === 'large') return { triangle: rotation };
  if (trait === 'flight') return { flight: true };
  return {};
}

export function blocksMovement(model: ModelId): boolean {
  return blocksSight(model) || model === 'fence' || model === 'battlement';
}

export function blocksSight(model: ModelId): boolean {
  return model === 'lowWall' || model === 'highWall';
}
