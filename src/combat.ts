import { edgeBetween, feetPerHex, heightAt, hexTrail, movementFeet, placementKey } from './board.ts';
import type { Hex } from './board.ts';
import type { ModelId } from './models/catalog';

export type Die = 4 | 6 | 8 | 10 | 12 | 20;
export type Roll = { die: Die; value: number };
type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
type Damage = { die: Die; count: number };
export type SpellLevel = 0 | 1 | 2 | 3 | 5;
export const conditionLabels = { frightened: 'Испуг', prone: 'Ничком', asleep: 'Сон' } as const;
export type Condition = keyof typeof conditionLabels;
export type ConditionEffect = { source: string; remaining?: number };

export const weapons = {
  unarmed: { name: 'Без оружия', range: 5, ability: 'str', hands: 1, damage: undefined },
  sword: { name: 'Длинный меч', range: 5, ability: 'str', hands: 1, damage: { die: 8, count: 1 } },
  dagger: { name: 'Кинжал', range: 5, ability: 'finesse', hands: 1, damage: { die: 4, count: 1 } },
  bow: { name: 'Короткий лук', range: 80, ability: 'dex', hands: 2, damage: { die: 6, count: 1 } },
  staff: { name: 'Посох', range: 5, ability: 'str', hands: 1, damage: { die: 6, count: 1 } },
  club: { name: 'Большая дубина', range: 5, ability: 'str', hands: 2, damage: { die: 8, count: 2 } },
} as const;
export type WeaponId = keyof typeof weapons;

export const armor = {
  none: { name: 'Без доспеха', base: 10, dexCap: Infinity },
  leather: { name: 'Кожаный доспех', base: 11, dexCap: Infinity },
  scale: { name: 'Чешуйчатый доспех', base: 14, dexCap: 2 },
  chain: { name: 'Кольчуга', base: 16, dexCap: null },
} as const;
export type ArmorId = keyof typeof armor;

export type Spell = {
  name: string; level: SpellLevel; range: number; radius: number; damage?: Damage;
  save?: 'con' | 'dex' | 'wis'; type: string; effect?: 'faith' | 'frightened' | 'asleep'; height?: number;
};
export const spells = {
  frost: { name: 'Луч холода', level: 0, range: 60, radius: 0, damage: { die: 8, count: 1 }, type: 'холод' },
  shatter: { name: 'Дребезги', level: 2, range: 60, radius: 10, damage: { die: 8, count: 3 }, save: 'con', type: 'звук' },
  fireball: { name: 'Огненный шар', level: 3, range: 150, radius: 20, damage: { die: 6, count: 8 }, save: 'dex', type: 'огонь' },
  flame: { name: 'Небесный огонь', level: 5, range: 60, radius: 10, height: 40,
    damage: { die: 6, count: 10 }, save: 'dex', type: '5d6 огонь + 5d6 излучение' },
  faith: { name: 'Щит веры', level: 1, range: 60, radius: 0, effect: 'faith', type: '+2 КД · концентрация' },
  dread: { name: 'Зов ужаса', level: 2, range: 30, radius: 0, save: 'wis', effect: 'frightened',
    type: 'Испуг на 2 хода при провале спасброска МДР' },
  slumber: { name: 'Сонная пыль', level: 1, range: 60, radius: 5, save: 'wis', effect: 'asleep',
    type: 'Сон на 2 хода при провале спасброска МДР' },
} satisfies Record<string, Spell>;
export type SpellId = keyof typeof spells;

type Profile = {
  hp: number; scores: [number, number, number, number, number, number];
  weapons: WeaponId[]; armor: ArmorId[]; shield?: boolean; book?: SpellId[];
};
const profiles: Partial<Record<ModelId, Profile>> = {
  warrior: { hp: 32, scores: [16, 12, 14, 10, 11, 12], weapons: ['sword', 'dagger', 'bow'], armor: ['chain', 'leather'], shield: true },
  mage: { hp: 22, scores: [8, 14, 12, 16, 13, 10], weapons: ['staff', 'dagger'], armor: [], book: ['frost', 'slumber', 'dread', 'shatter', 'fireball'] },
  ranger: { hp: 26, scores: [12, 16, 14, 10, 14, 10], weapons: ['bow', 'sword', 'dagger'], armor: ['leather', 'scale'] },
  winged: { hp: 26, scores: [10, 16, 12, 14, 12, 12], weapons: ['bow', 'dagger'], armor: ['leather'], book: ['frost', 'faith', 'flame'] },
  goblin: { hp: 7, scores: [8, 14, 10, 10, 8, 8], weapons: ['sword', 'bow'], armor: ['leather'], shield: true },
  ogre: { hp: 48, scores: [18, 8, 16, 5, 9, 7], weapons: ['club'], armor: [] },
  colossus: { hp: 72, scores: [20, 8, 18, 7, 10, 8], weapons: ['club'], armor: ['scale'] },
};

export type Actor = {
  maxHp: number; hp: number; speed: number; scores: Record<Ability, number>;
  carried: { weapons: readonly WeaponId[]; armor: readonly ArmorId[]; shield: boolean };
  weapon: WeaponId; armor: ArmorId; shield: boolean; book: readonly SpellId[]; slots: Record<Exclude<SpellLevel, 0>, number>;
  faith?: { caster: string; remaining: number };
  conditions: Partial<Record<Condition, ConditionEffect>>;
  inspiration: boolean;
  darkvision: number; runUp: number;
  movement: number; turnSpeed: number; action: boolean; bonus: boolean; dodging: boolean; slowed: boolean; recovery: boolean;
};

export function makeActor(model: ModelId): Actor | undefined {
  const profile = profiles[model];
  if (!profile) return;
  const [str, dex, con, int, wis, cha] = profile.scores;
  return {
    maxHp: profile.hp, hp: profile.hp, speed: movementFeet, scores: { str, dex, con, int, wis, cha },
    carried: { weapons: ['unarmed', ...profile.weapons], armor: ['none', ...profile.armor], shield: Boolean(profile.shield) },
    weapon: profile.weapons[0] ?? 'unarmed', armor: profile.armor[0] ?? 'none', shield: Boolean(profile.shield),
    book: profile.book ?? [], slots: { 1: model === 'winged' || model === 'mage' ? 2 : 0, 2: model === 'mage' ? 2 : 0,
      3: model === 'mage' ? 2 : 0, 5: model === 'winged' ? 1 : 0 },
    darkvision: model === 'goblin' || model === 'ogre' || model === 'colossus' ? 60 : 0,
    runUp: 0,
    conditions: {}, inspiration: model === 'warrior',
    movement: movementFeet, turnSpeed: movementFeet, action: true, bonus: true,
    dodging: false, slowed: false, recovery: model === 'warrior',
  };
}

export function endTurn(actor: Actor) {
  for (const condition of ['frightened', 'asleep'] as const) {
    const effect = actor.conditions[condition];
    if (effect?.remaining !== undefined && --effect.remaining <= 0) delete actor.conditions[condition];
  }
}

export function applyCondition(actor: Actor, condition: Condition, source: string) {
  actor.conditions[condition] = { source, remaining: condition === 'prone' ? undefined : 2 };
  if (condition === 'asleep') actor.conditions.prone = { source };
}

export function receiveDamage(actor: Actor, points: number) {
  actor.hp = Math.max(0, actor.hp - points);
  if (points > 0) delete actor.conditions.asleep;
}

export function rerollAttack(actor: Actor, dice: Roll[], index: number, replacement = roll(20)[0]) {
  if (!actor.inspiration || dice[index]?.die !== 20 || replacement.die !== 20) return false;
  dice[index] = replacement;
  actor.inspiration = false;
  return true;
}

export function modifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function armorClass(actor: Actor): number {
  const item = armor[actor.armor];
  return item.base + (item.dexCap === null ? 0 : Math.min(item.dexCap, modifier(actor.scores.dex))) +
    (actor.shield ? 2 : 0) + (actor.faith ? 2 : 0);
}

export function expireFaith(actors: Iterable<Actor>, caster: string, tick = false) {
  for (const actor of actors) {
    if (actor.faith?.caster !== caster) continue;
    if (!tick || --actor.faith.remaining <= 0) actor.faith = undefined;
  }
}

export function equipWeapon(actor: Actor, id: WeaponId) {
  if (!actor.carried.weapons.includes(id)) return;
  actor.weapon = id;
  if (weapons[id].hands === 2) actor.shield = false;
}

export function weaponModifier(actor: Actor): number {
  const ability = weapons[actor.weapon].ability;
  return ability === 'finesse' ? modifier(Math.max(actor.scores.str, actor.scores.dex)) : modifier(actor.scores[ability]);
}

export const proficiency = 2;
export const spellAttack = (actor: Actor) => proficiency + modifier(actor.scores.int);
export const spellDifficulty = (actor: Actor) => 8 + spellAttack(actor);

export function roll(die: Die, count = 1): Roll[] {
  return Array.from({ length: count }, () => ({ die, value: 1 + Math.floor(Math.random() * die) }));
}

export function rollTotal(rolls: Roll[]): number {
  return rolls.reduce((total, item) => total + item.value, 0);
}

export function beginTurn(actor: Actor) {
  actor.turnSpeed = Math.max(0, actor.speed - (actor.slowed ? 10 : 0));
  actor.movement = actor.turnSpeed;
  actor.slowed = false;
  actor.action = true;
  actor.bonus = true;
  actor.dodging = false;
  actor.runUp = 0;
}

export function spendMovement(actor: Actor, cost: number): boolean {
  if (!Number.isFinite(cost) || cost < 0 || cost > actor.movement) return false;
  actor.movement -= cost;
  return true;
}

export type Initiative = { id: string; score: number; dex: number };
export type Encounter = { round: number; active?: string; order: Initiative[] };

export function sortInitiative(order: Initiative[]) {
  return order.sort((a, b) => b.score - a.score || b.dex - a.dex);
}

export function advanceTurn(encounter: Encounter, eligible: (id: string) => boolean) {
  const start = encounter.order.findIndex(entry => entry.id === encounter.active);
  for (let step = 1; step <= encounter.order.length; step++) {
    const index = (start + step) % encounter.order.length;
    const { id } = encounter.order[index];
    if (!eligible(id)) continue;
    if (start >= 0 && index <= start) encounter.round++;
    encounter.active = id;
    return id;
  }
  encounter.active = undefined;
}

export function feetBetween(a: Hex, b: Hex): number {
  return feetPerHex * Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));
}

export function lineOpen(a: Hex, b: Hex, walls: ReadonlySet<string>, heights?: ReadonlyMap<string, number>): boolean {
  if (!walls.size && !heights?.size) return true;
  const trail = hexTrail(a, b);
  const steps = trail.length - 1;
  const from = heightAt(a, heights) + 4;
  const to = heightAt(b, heights) + 4;
  for (let index = 1; index <= steps; index++) {
    const previous = trail[index - 1];
    const hex = trail[index];
    const wall = walls.has(placementKey({ kind: 'edge', edge: edgeBetween(previous, hex) }));
    const eye = from + (to - from) * (index - 0.5) / steps;
    if (wall && eye <= Math.max(heightAt(previous, heights), heightAt(hex, heights)) + 6) return false;
    if (index < steps && heightAt(hex, heights) > from + (to - from) * index / steps) return false;
  }
  return true;
}

export function areaAt(origin: Hex, radius: number, board: Hex[], walls: ReadonlySet<string>,
  heights?: ReadonlyMap<string, number>, cylinder?: number): Hex[] {
  return board.filter(hex => {
    const height = heightAt(hex, heights) - heightAt(origin, heights);
    const distance = feetBetween(origin, hex);
    const inside = cylinder ? distance <= radius && height >= 0 && height <= cylinder : Math.hypot(distance, height) <= radius;
    return inside && lineOpen(origin, hex, walls, heights);
  });
}
