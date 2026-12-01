import { canPlace, canStand, edgeBetween, footprint, heightAt, hexKey, internalEdges, isPlayable, jumpRange, movementRange,
  neighbor, placementKey } from './board.ts';
import type { Hex, Placement, Route } from './board.ts';
import { floorStairCost, lanternSources, lightAt, scenes, waterPaths } from './layout.ts';
import type { Floor, Piece, SceneId, SceneLayout } from './layout.ts';
import { blocksMovement, blocksSight, models, movementFor } from './models/catalog.ts';
import type { ModelId } from './models/catalog.ts';
import { advanceTurn, applyCondition, areaAt, armorClass, beginTurn, conditionLabels, endTurn, equipWeapon, expireFaith,
  feetBetween, lineOpen, makeActor, modifier, proficiency, receiveDamage, rerollAttack, roll, rollTotal, sortInitiative,
  spendMovement, spellAttack, spellDifficulty, spells, weaponModifier, weapons } from './combat.ts';
import type { Actor, ArmorId, Die, Encounter, Roll, Spell, SpellId, WeaponId } from './combat.ts';

export type FloorData = { terrain: string[]; heights: [string, number][]; rivers: Hex[][] };
export type Table = {
  floors: { 1: FloorData; 2?: FloorData }; pieces: Piece[];
  actors: Record<string, Actor>; encounter?: Encounter; fog: boolean; lighting: boolean; log: string[];
  owners: Record<string, string>;
};
export type World = { scene: SceneId; tables: Record<SceneId, Table> };
export type Effect = { title: string; text: string; dice?: Roll[]; path?: Hex[]; piece?: string;
  travel?: 'walk' | 'climb' | 'jump'; target?: string; ranged?: boolean };
type History = { before: World; after: World; effect?: Effect };
type Receipt = { id: string; who: string; revision: number; effect?: Effect };
export type Party = { version: 1; revision: number; world: World; undo: History[]; redo: History[]; receipts: Receipt[] };
type Turn = 'start' | 'next' | 'stop' | 'rest';
type ActorVerb = 'remove' | 'stairs' | 'dash' | 'dodge' | 'observe' | 'stand' | 'recovery';
type ActorIntent = { [K in ActorVerb]: { kind: K; id: string } }[ActorVerb];
export type Intent =
  | { kind: 'scene'; scene: SceneId }
  | { kind: 'assign'; member: string; piece?: string }
  | { kind: 'undo' | 'redo' }
  | { kind: 'move'; id: string; hex: Hex; travel: 'walk' | 'climb' | 'jump' }
  | { kind: 'add'; floor: Floor; model: ModelId; placement: Placement }
  | { kind: 'edit'; id: string; placement: Placement; rotation: number }
  | ActorIntent
  | { kind: 'attack' | 'shove' | 'cast'; id: string; target?: string; hex?: Hex; spell?: SpellId; inspiration?: boolean }
  | { kind: 'equip'; id: string; slot: 'weapon' | 'armor' | 'shield' | 'inspiration'; value: string | boolean }
  | { kind: 'turn'; action: Turn; id?: string }
  | { kind: 'terrain'; floor: Floor; hex: Hex; tool: 'plain' | 'rough' | 'raise' | 'lower' }
  | { kind: 'river'; floor: Floor; path: Hex[] }
  | { kind: 'fog' | 'lighting'; value: boolean }
  | { kind: 'roll'; die: Die };
export type Command = { id: string; base: number; intent: Intent };
export type Rules = { who: string; dm: string; members: ReadonlySet<string> };

const tableLimit = 32;
const dieTypes = new Set([4, 6, 8, 10, 12, 20]);
const deny = (message: string): never => { throw new Error(message); };
const rule = (ok: unknown, message = 'Действие недоступно.') => { if (!ok) deny(message); };
export const floorOf = (piece: Piece) => piece.floor ?? 1;
const marked = (layout: SceneLayout): FloorData =>
  ({ terrain: [...layout.terrain], heights: [...(layout.heights ?? [])], rivers: structuredClone(layout.rivers ?? []) });
export const tableFor = (world: World) => world.tables[world.scene];
export const floorLayout = (scene: SceneId, floor: Floor) => floor === 1 ? scenes[scene] : scenes[scene].upperFloor;

export function newWorld(scene: SceneId): World {
  const tables = {} as World['tables'];
  for (const id of Object.keys(scenes) as SceneId[]) {
    const layout = scenes[id];
    tables[id] = { floors: { 1: marked(layout), 2: layout.upperFloor && marked(layout.upperFloor) },
      pieces: [...layout.layout(), ...(layout.upperFloor?.layout() ?? [])], actors: {}, fog: false, lighting: true, log: [], owners: {} };
  }
  return { scene, tables };
}

export const newParty = (world: World): Party => ({ version: 1, revision: 0, world: structuredClone(world), undo: [], redo: [], receipts: [] });

export function layoutFor(scene: SceneId, table: Table, floor: Floor): SceneLayout {
  const base = floorLayout(scene, floor);
  const saved = table.floors[floor];
  if (!base || !saved) return deny('Этаж недоступен.');
  const pieces = table.pieces.filter(piece => floorOf(piece) === floor);
  const stairs = new Map(pieces.flatMap(piece => piece.model === 'stairs' && piece.placement.kind === 'edge'
    ? [[placementKey(piece.placement), piece.placement.edge] as const] : []));
  return { ...base, terrain: new Set(saved.terrain), heights: new Map(saved.heights), rivers: structuredClone(saved.rivers), stairs,
    light: { background: base.light?.background ?? 'bright', sources: lanternSources(pieces) } };
}

export function canControl(table: Table, member: string, dm: string, id: string) {
  return member === dm || (Object.hasOwn(table.owners, member) && table.owners[member] === id);
}

function actorFor(table: Table, piece: Piece): Actor | undefined {
  if (!Object.hasOwn(table.actors, piece.id)) {
    const actor = makeActor(piece.model);
    if (actor) table.actors[piece.id] = actor;
  }
  return table.actors[piece.id];
}

function cellsFor(piece: Piece): Hex[] {
  return piece.placement.kind === 'hex' ? footprint(piece.placement.hex, movementFor(piece.model, piece.rotation)) : [];
}

function grid(table: Table, floor: Floor, board: SceneLayout, ignore?: string) {
  const occupied = new Set<string>();
  const walls = new Set<string>();
  const sight = new Set<string>();
  for (const piece of table.pieces) {
    if (floorOf(piece) !== floor || piece.id === ignore) continue;
    for (const hex of cellsFor(piece)) occupied.add(hexKey(hex));
    if (piece.placement.kind === 'edge') {
      if (blocksMovement(piece.model)) walls.add(placementKey(piece.placement));
      if (blocksSight(piece.model)) sight.add(placementKey(piece.placement));
    }
  }
  const playable = (hex: Hex) => isPlayable(hex, board.radius, board.playable);
  const permit = (placement: Placement, model: ModelId, rotation: number) => {
    if (placement.kind === 'hex') return canStand(footprint(placement.hex, movementFor(model, rotation)),
      { occupied, walls, ...board });
    const edge = placement.edge;
    if (!edge || !Number.isInteger(edge.side) || edge.side < 0 || edge.side > 5 || !validHex(edge.hex)) return false;
    const next = neighbor(edge);
    const local = table.pieces.filter(piece => piece.id !== ignore && floorOf(piece) === floor);
    if ((!playable(edge.hex) && !playable(next)) || !canPlace(placement, local.map(piece => piece.placement), board.radius)) return false;
    if (model === 'stairs') return playable(edge.hex) && playable(next) &&
      Math.abs(heightAt(edge.hex, board.heights) - heightAt(next, board.heights)) === 5;
    return !blocksMovement(model) || !local.some(piece => piece.model === 'colossus' && internalEdges(cellsFor(piece))
      .some(other => placementKey({ kind: 'edge', edge: other }) === placementKey(placement)));
  };
  return { occupied, walls, sight, playable, permit, radius: board.radius, heights: board.heights,
    stairs: board.stairs, playableCells: board.playable };
}

function validHex(hex: unknown): hex is Hex {
  const cell = hex as Hex | null;
  return Boolean(cell && Number.isInteger(cell.q) && Number.isInteger(cell.r) && Math.abs(cell.q) <= 100 && Math.abs(cell.r) <= 100);
}

function validPlacement(value: Placement) {
  return value?.kind === 'hex' ? validHex(value.hex) : value?.kind === 'edge' && validHex(value.edge?.hex) &&
    Number.isInteger(value.edge.side) && value.edge.side >= 0 && value.edge.side < 6;
}

function addLog(table: Table, text: string) {
  table.log.push(text);
  if (table.log.length > 40) table.log.shift();
}

function startTurn(table: Table, id: string) {
  expireFaith(Object.values(table.actors), id, true);
  beginTurn(table.actors[id]);
}

function nextTurn(table: Table) {
  const encounter = table.encounter!;
  if (encounter.active && table.actors[encounter.active]) endTurn(table.actors[encounter.active]);
  const id = advanceTurn(encounter, candidate => (table.actors[candidate]?.hp ?? 0) > 0);
  if (id) startTurn(table, id);
  return id;
}

export function applyCommand(party: Party, command: Command, rules: Rules): { party: Party; effect?: Effect; duplicate?: Receipt } {
  rule(rules.members.has(rules.who), 'Участник не входит в сессию.');
  rule(typeof command?.id === 'string' && /^[a-zA-Z0-9-]{8,80}$/.test(command.id), 'Неверный идентификатор команды.');
  const receipt = party.receipts.find(item => item.id === command.id && item.who === rules.who);
  if (receipt) return { party, effect: receipt.effect, duplicate: receipt };
  rule(command.base === party.revision, 'Ревизия устарела. Повторите действие после синхронизации.');
  const intent = command.intent;
  rule(intent && typeof intent.kind === 'string');
  const dm = rules.who === rules.dm;
  const before = party.world;
  let world = structuredClone(before);
  const table = tableFor(world);
  let undo = party.undo;
  let redo = party.redo;
  let effect: Effect | undefined;
  if (intent.kind === 'undo' || intent.kind === 'redo') {
    rule(dm, 'Отмена и возврат доступны ДМ.');
    const stack = intent.kind === 'undo' ? undo : redo;
    const record = stack.at(-1) ?? deny('История пуста.');
    world = structuredClone(intent.kind === 'undo' ? record.before : record.after);
    for (const scene of Object.keys(world.tables) as SceneId[]) {
      world.tables[scene].owners = Object.fromEntries(Object.entries(before.tables[scene].owners)
        .filter(([, id]) => world.tables[scene].pieces.some(piece => piece.id === id)));
    }
    if (intent.kind === 'undo') {
      undo = undo.slice(0, -1);
      redo = [...redo, record];
      effect = { title: 'Отмена', text: record.effect?.title ?? 'Правка партии' };
    } else {
      redo = redo.slice(0, -1);
      undo = [...undo, record];
      effect = record.effect;
    }
  } else if (intent.kind === 'assign') {
    rule(dm && rules.members.has(intent.member), 'Назначать героев может только ДМ.');
    if (!intent.piece) delete table.owners[intent.member];
    else {
      rule(table.pieces.some(piece => piece.id === intent.piece && models[piece.model].category === 'hero'), 'Выберите героя.');
      rule(!Object.entries(table.owners).some(([member, id]) => member !== intent.member && id === intent.piece),
        'У героя уже есть игрок.');
      table.owners[intent.member] = intent.piece;
    }
  } else {
    effect = applyIntent(world, table, command, rules);
    undo = [...undo.slice(1 - tableLimit), { before, after: world, effect }];
    redo = [];
  }
  const revision = party.revision + 1;
  return { party: { version: 1, revision, world, undo, redo,
    receipts: [...party.receipts.slice(-255), { id: command.id, who: rules.who, revision, effect }] }, effect };
}

function applyIntent(world: World, table: Table, command: Command, rules: Rules): Effect | undefined {
  const intent = command.intent;
  const dm = rules.who === rules.dm;
  const requireDm = () => rule(dm, 'Действие доступно только ДМ.');
  if (intent.kind === 'scene') {
    requireDm();
    rule(Object.hasOwn(scenes, intent.scene));
    world.scene = intent.scene;
    return;
  }
  if (intent.kind === 'fog' || intent.kind === 'lighting') {
    requireDm();
    rule(typeof intent.value === 'boolean');
    table[intent.kind] = intent.value;
    return;
  }
  if (intent.kind === 'roll') {
    rule(dm || Object.hasOwn(table.owners, rules.who));
    rule(dieTypes.has(intent.die));
    const dice = roll(intent.die);
    const text = `d${intent.die} · ${dice[0].value}`;
    addLog(table, text);
    return { title: 'Бросок', text, dice };
  }
  if (intent.kind === 'turn') return applyTurn(table, intent, rules);

  const id = 'id' in intent && typeof intent.id === 'string' ? intent.id : undefined;
  const piece = table.pieces.find(item => item.id === id);
  const floor = piece ? floorOf(piece) : 'floor' in intent ? intent.floor : 1;
  rule(floor === 1 || floor === 2);
  const board = layoutFor(world.scene, table, floor);
  const layer = table.floors[floor]!;
  const area = grid(table, floor, board, id);
  if (intent.kind === 'terrain' || intent.kind === 'river') {
    requireDm();
    const water = new Set(waterPaths(board).flat().map(hexKey));
    if (intent.kind === 'river') {
      rule(Array.isArray(intent.path) && intent.path.length >= 2 && intent.path.length <= board.cells.length);
      const base = board.floorElevation ?? 0;
      const seen = new Set<string>();
      for (const [index, hex] of intent.path.entries()) {
        rule(validHex(hex) && area.playable(hex));
        const key = hexKey(hex);
        rule(!water.has(key) && !seen.has(key) && heightAt(hex, board.heights) === base);
        rule(index === 0 || feetBetween(intent.path[index - 1], hex) === 5);
        seen.add(key);
        board.terrain.add(key);
      }
      layer.rivers.push(intent.path);
    } else {
      const { hex, tool } = intent;
      rule(validHex(hex) && area.playable(hex));
      const key = hexKey(hex);
      if (tool === 'plain' || tool === 'rough') {
        if (tool === 'plain') board.terrain.delete(key);
        else board.terrain.add(key);
      } else {
        rule(tool === 'raise' || tool === 'lower');
        const base = board.floorElevation ?? 0;
        const height = heightAt(hex, board.heights) + (tool === 'raise' ? 5 : -5);
        rule(height >= base && height <= base + 30 && !water.has(key));
        rule(!board.floorStairs?.some(stair => hexKey(floor === 1 ? stair.lower : stair.upper) === key));
        rule(!table.pieces.some(other => floorOf(other) === floor && (
          other.model === 'stairs' && other.placement.kind === 'edge' &&
          [other.placement.edge.hex, neighbor(other.placement.edge)].some(cell => hexKey(cell) === key) ||
          other.model === 'colossus' && cellsFor(other).some(cell => hexKey(cell) === key))));
        if (height) board.heights!.set(key, height);
        else board.heights!.delete(key);
        layer.heights = [...board.heights!];
      }
    }
    layer.terrain = [...board.terrain];
    return;
  }
  if (intent.kind === 'add' || intent.kind === 'edit' || intent.kind === 'remove') {
    requireDm();
    if (intent.kind === 'remove') {
      rule(piece);
      if (table.encounter?.active === id) {
        if (table.actors[id!]) table.actors[id!].hp = 0;
        nextTurn(table);
      }
      if (table.encounter) table.encounter.order = table.encounter.order.filter(entry => entry.id !== id);
      table.pieces = table.pieces.filter(item => item.id !== id);
      delete table.actors[id!];
      expireFaith(Object.values(table.actors), id!);
      for (const member of Object.keys(table.owners)) if (table.owners[member] === id) delete table.owners[member];
      return;
    }
    const model = intent.kind === 'add' ? intent.model : piece?.model;
    const rotation = intent.kind === 'add' ? 0 : intent.rotation;
    rule(typeof model === 'string' && Object.hasOwn(models, model));
    rule(Number.isInteger(rotation) && rotation >= 0 && rotation < 6 && validPlacement(intent.placement));
    rule(models[model!].category === 'wall' ? intent.placement.kind === 'edge' : intent.placement.kind === 'hex');
    rule(area.permit(intent.placement, model!, rotation), 'Клетка или ребро недоступны.');
    if (intent.kind === 'add') {
      const next = { id: `party-${command.id}`, placement: intent.placement, model: model!, rotation, floor };
      rule(!table.pieces.some(other => other.id === next.id));
      table.pieces.push(next);
      const actor = actorFor(table, next);
      if (actor && table.encounter) {
        const dex = modifier(actor.scores.dex);
        table.encounter.order.push({ id: next.id, dex, score: roll(20)[0].value + dex });
        sortInitiative(table.encounter.order);
        if (!table.encounter.active) { table.encounter.active = next.id; startTurn(table, next.id); }
      }
    } else Object.assign(piece!, { placement: intent.placement, rotation });
    return;
  }
  const unit = piece ?? deny('Фигурка не найдена.');
  rule(canControl(table, rules.who, rules.dm, unit.id), 'Этот герой закреплён за другим участником.');
  const actor = actorFor(table, unit) ?? deny('Фигурка не является персонажем.');
  if (intent.kind === 'equip') {
    rule(!table.encounter);
    if (intent.slot === 'inspiration') {
      requireDm();
      rule(typeof intent.value === 'boolean');
      actor.inspiration = intent.value as boolean;
    } else if (intent.slot === 'weapon') {
      rule(actor.carried.weapons.includes(intent.value as WeaponId));
      equipWeapon(actor, intent.value as WeaponId);
    } else if (intent.slot === 'armor') {
      rule(actor.carried.armor.includes(intent.value as ArmorId));
      actor.armor = intent.value as ArmorId;
    } else {
      rule(intent.slot === 'shield' && typeof intent.value === 'boolean' && actor.carried.shield);
      actor.shield = Boolean(intent.value && weapons[actor.weapon].hands !== 2);
    }
    return;
  }
  rule(actor.hp > 0 && !actor.conditions.asleep && (!table.encounter || table.encounter.active === unit.id), 'Сейчас нельзя действовать этой фигуркой.');
  if (intent.kind === 'move' || intent.kind === 'stairs') {
    rule(unit.placement.kind === 'hex');
    const origin = (unit.placement as Extract<Placement, { kind: 'hex' }>).hex;
    const budget = table.encounter ? actor.movement : actor.speed;
    const movement = movementFor(unit.model, unit.rotation);
    let route: Route | undefined;
    let targetFloor = floor;
    let travel: NonNullable<Effect['travel']> = 'walk';
    const fear = table.pieces.find(other => other.id === actor.conditions.frightened?.source && floorOf(other) === floor);
    const away = fear ? (from: Hex, to: Hex) => !cellsFor(fear).some(hex => feetBetween(from, hex) > feetBetween(to, hex) &&
      lineOpen(from, hex, area.sight, board.heights) && visibleInLight(table, board, actor, from, hex)) : undefined;
    if (intent.kind === 'stairs') {
      targetFloor = floor === 1 ? 2 : 1;
      const stair = board.floorStairs?.find(link => hexKey(floor === 1 ? link.lower : link.upper) === hexKey(origin));
      const next = stair && (floor === 1 ? stair.upper : stair.lower);
      rule(next && !actor.conditions.prone && budget >= floorStairCost);
      const landing = grid(table, targetFloor, layoutFor(world.scene, table, targetFloor), id);
      rule(landing.permit({ kind: 'hex', hex: next! }, unit.model, unit.rotation));
      route = { path: [origin, next!], cost: floorStairCost };
    } else {
      travel = intent.travel;
      rule(validHex(intent.hex) && area.playable(intent.hex) && ['walk', 'climb', 'jump'].includes(travel));
      rule(travel === 'walk' || !actor.conditions.prone);
      if (travel === 'climb' || actor.conditions.prone) movement.flight = false;
      const movementGrid = { ...area, playable: area.playableCells, allowStep: away };
      const divisor = actor.runUp >= 10 ? 1 : 2;
      const routes = travel === 'jump' ? jumpRange(origin, movementGrid, movement, budget,
        Math.floor(actor.scores.str / divisor), Math.max(0, Math.floor((3 + modifier(actor.scores.str)) / divisor))) :
        movementRange(origin, movementGrid, movement, board.terrain, budget, travel === 'climb', Boolean(actor.conditions.prone));
      route = routes.get(hexKey(intent.hex));
    }
    if (!route) return deny('Доступного маршрута нет.');
    if (table.encounter) rule(spendMovement(actor, route.cost));
    actor.runUp = intent.kind === 'stairs' || travel !== 'walk' || movement.flight ? 0 : actor.runUp + (route.path.length - 1) * 5;
    unit.placement = { kind: 'hex', hex: route.path.at(-1)! };
    unit.floor = targetFloor;
    const text = `${models[unit.model].name} · ${route.cost} фт движения`;
    addLog(table, text);
    return { title: 'Перемещение', text, piece: unit.id, path: intent.kind === 'move' ? route.path : undefined, travel };
  }
  if (intent.kind === 'stand') {
    rule(actor.conditions.prone);
    if (table.encounter) rule(spendMovement(actor, Math.floor(actor.turnSpeed / 2)));
    delete actor.conditions.prone;
    addLog(table, `${models[unit.model].name} · Встал.`);
    return;
  }
  if (intent.kind === 'recovery') {
    rule(actor.bonus && actor.recovery && actor.hp < actor.maxHp);
    const dice = roll(10);
    const points = Math.min(actor.maxHp - actor.hp, rollTotal(dice) + 3);
    actor.hp += points;
    actor.recovery = actor.bonus = false;
    const text = `Второе дыхание · +${points} ОЗ`;
    addLog(table, text);
    return { title: 'Второе дыхание', text, dice };
  }
  if (intent.kind === 'attack' || intent.kind === 'shove' || intent.kind === 'cast') {
    return attack(table, board, area.sight, unit, actor, intent, dm);
  }
  rule(!table.encounter || actor.action);
  if (table.encounter) actor.action = false;
  if (intent.kind === 'dash' || intent.kind === 'dodge') {
    rule(table.encounter);
    if (intent.kind === 'dash') actor.movement += actor.turnSpeed;
    else actor.dodging = true;
    addLog(table, `${models[unit.model].name} · ${intent.kind === 'dash' ? 'Рывок' : 'Уклонение'}.`);
    return;
  }
  if (intent.kind === 'observe') {
    const hex = cellsFor(unit)[0];
    const light = table.lighting ? lightAt(board, hex) : 'bright';
    const dark = light === 'dark' && !actor.darkvision;
    const dim = light === 'dim' ? !actor.darkvision : light === 'dark' && Boolean(actor.darkvision);
    const dice = dark ? [] : roll(20, dim ? 2 : 1);
    const text = dark ? 'В темноте детали не видны.' : String(Math.min(...dice.map(item => item.value)) + modifier(actor.scores.wis));
    addLog(table, `Восприятие · ${text}`);
    return { title: 'Восприятие', text, dice };
  }
  return deny('Неизвестная команда.');
}

function applyTurn(table: Table, intent: Extract<Intent, { kind: 'turn' }>, rules: Rules): Effect | undefined {
  const dm = rules.dm === rules.who;
  if (intent.action === 'next') {
    rule(table.encounter && (dm || (table.encounter.active && table.encounter.active === intent.id &&
      canControl(table, rules.who, rules.dm, intent.id))), 'Завершить можно только свой ход.');
    nextTurn(table);
    addLog(table, `Следующий ход · раунд ${table.encounter!.round}.`);
    return;
  }
  rule(dm, 'Требуются права ДМ.');
  if (intent.action === 'start') {
    rule(!table.encounter);
    const dice: Roll[] = [];
    const order = sortInitiative(table.pieces.flatMap(piece => {
      const actor = actorFor(table, piece);
      if (!actor || actor.hp <= 0) return [];
      const result = roll(20)[0];
      dice.push(result);
      const dex = modifier(actor.scores.dex);
      return [{ id: piece.id, dex, score: result.value + dex }];
    }));
    rule(order.length);
    table.encounter = { order, active: order[0].id, round: 1 };
    startTurn(table, order[0].id);
    const text = 'Бой начался · раунд 1.';
    addLog(table, text);
    return { title: 'Инициатива', text, dice };
  }
  if (intent.action === 'stop') {
    rule(table.encounter);
    delete table.encounter;
    for (const actor of Object.values(table.actors)) actor.dodging = actor.slowed = false;
    addLog(table, 'Бой завершён.');
  } else {
    rule(intent.action === 'rest' && !table.encounter);
    for (const piece of table.pieces) {
      const actor = actorFor(table, piece);
      const fresh = makeActor(piece.model);
      if (!actor || !fresh) continue;
      Object.assign(actor, { hp: fresh.maxHp, slots: fresh.slots, recovery: fresh.recovery, slowed: false, faith: undefined, conditions: {} });
      beginTurn(actor);
    }
    addLog(table, 'Отдых завершён.');
  }
}

function visibleInLight(table: Table, board: SceneLayout, actor: Actor, from: Hex, to: Hex) {
  return !table.lighting || lightAt(board, to) !== 'dark' || actor.darkvision >= feetBetween(from, to);
}

function attack(table: Table, board: SceneLayout, walls: ReadonlySet<string>, unit: Piece, actor: Actor,
  intent: Extract<Intent, { kind: 'attack' | 'cast' | 'shove' }>, dm: boolean): Effect {
  let spell: Spell | undefined;
  if (intent.kind === 'cast') {
    rule(intent.spell && actor.book.includes(intent.spell));
    spell = spells[intent.spell!];
    rule(!spell.level || actor.slots[spell.level] > 0);
  }
  const faith = spell?.effect === 'faith';
  rule(!table.encounter || (faith ? actor.bonus : actor.action));
  const origin = cellsFor(unit);
  const weapon = weapons[actor.weapon];
  const range = intent.kind === 'shove' ? 5 : spell?.range ?? weapon.range;
  const canReach = (hex: Hex, max = range) => origin.some(from =>
    Math.hypot(feetBetween(from, hex), heightAt(from, board.heights) - heightAt(hex, board.heights)) <= max &&
    lineOpen(from, hex, walls, board.heights));
  const sees = (hex: Hex) => origin.some(from => feetBetween(from, hex) <= Math.max(30, actor.darkvision) &&
    lineOpen(from, hex, walls, board.heights) && visibleInLight(table, board, actor, from, hex));
  const sameFloor = table.pieces.filter(other => floorOf(other) === floorOf(unit));
  let targets: Piece[];
  if (spell?.radius) {
    const hex = intent.hex;
    rule(validHex(hex) && isPlayable(hex!, board.radius, board.playable) && canReach(hex!));
    const area = new Set(areaAt(hex!, spell.radius, board.cells, walls, board.heights, spell.height).map(hexKey));
    targets = sameFloor.filter(other => (actorFor(table, other)?.hp ?? 0) > 0 && cellsFor(other).some(cell => area.has(hexKey(cell))));
  } else {
    const target = sameFloor.find(other => other.id === intent.target) ?? deny('Цель не найдена.');
    rule((target.id !== unit.id || faith) && (actorFor(table, target)?.hp ?? 0) > 0);
    rule(cellsFor(target).some(hex => canReach(hex) && (dm || sees(hex))), 'Цель вне дальности или обзора.');
    targets = [target];
  }
  if (table.encounter) {
    if (faith) actor.bonus = false;
    else actor.action = false;
  }
  if (spell?.level) actor.slots[spell.level]--;
  const title = intent.kind === 'shove' ? 'Сбить с ног' : spell?.name ?? weapon.name;
  const dice: Roll[] = [];
  function toss(die: Die, count = 1) {
    const result = roll(die, count);
    dice.push(...result);
    return result;
  }
  const hurt = (target: Piece, health: Actor, amount: number) => {
    if (amount > 0 && Object.values(table.actors).some(other => other.faith?.caster === target.id) &&
      (health.hp <= amount || toss(20)[0].value + modifier(health.scores.con) < Math.max(10, Math.floor(amount / 2)))) {
      expireFaith(Object.values(table.actors), target.id);
    }
    receiveDamage(health, amount);
    if (intent.spell === 'frost') health.slowed = true;
  };
  let text: string;
  if (faith) {
    expireFaith(Object.values(table.actors), unit.id);
    actorFor(table, targets[0])!.faith = { caster: unit.id, remaining: 100 };
    text = 'Щит веры · +2 КД на 100 ходов.';
  } else if (intent.kind === 'shove' || spell?.effect === 'frightened' || spell?.effect === 'asleep') {
    const condition = intent.kind === 'shove' ? 'prone' : spell!.effect as 'frightened' | 'asleep';
    const dc = condition === 'prone' ? 8 + proficiency + modifier(actor.scores.str) : spellDifficulty(actor);
    text = targets.map(target => {
      const health = actorFor(table, target)!;
      const bonus = modifier(condition === 'prone' ? Math.max(health.scores.str, health.scores.dex) : health.scores.wis);
      const passed = toss(20)[0].value + bonus >= dc && !(condition === 'prone' && health.conditions.asleep);
      if (!passed) {
        applyCondition(health, condition, unit.id);
        if (condition === 'asleep') expireFaith(Object.values(table.actors), target.id);
      }
      return `${models[target.model].name} · ${passed ? 'сопротивляется' : conditionLabels[condition]}`;
    }).join(', ') || 'Нет целей.';
  } else if (spell?.save && spell.damage) {
    const total = rollTotal(toss(spell.damage.die, spell.damage.count));
    const save = spell.save;
    text = targets.map(target => {
      const health = actorFor(table, target)!;
      const score = Math.max(...toss(20, save === 'dex' && health.dodging ? 2 : 1).map(item => item.value)) + modifier(health.scores[save]);
      const amount = score >= spellDifficulty(actor) && !(save === 'dex' && health.conditions.asleep) ? Math.floor(total / 2) : total;
      hurt(target, health, amount);
      return `${models[target.model].name} −${amount} ОЗ`;
    }).join(', ') || 'Нет целей.';
  } else {
    const target = targets[0];
    const health = actorFor(table, target)!;
    const close = cellsFor(target).some(hex => canReach(hex, 5));
    const seen = cellsFor(target).some(to => origin.some(from => visibleInLight(table, board, health, to, from)));
    const seeing = cellsFor(target).some(to => origin.some(from => visibleInLight(table, board, actor, from, to)));
    const frightened = sameFloor.find(other => other.id === actor.conditions.frightened?.source);
    const nearEnemy = range > 5 && sameFloor.some(other => models[other.model].category !== models[unit.model].category &&
      (actorFor(table, other)?.hp ?? 0) > 0 && cellsFor(other).some(hex => canReach(hex, 5)));
    const advantage = !seen || Boolean(health.conditions.asleep || (health.conditions.prone && close));
    const disadvantage = !seeing || nearEnemy || Boolean(actor.conditions.prone || (health.conditions.prone && !close) ||
      (health.dodging && seen && !health.conditions.asleep) || frightened && cellsFor(frightened).some(sees));
    const attackRolls = roll(20, advantage !== disadvantage ? 2 : 1);
    dice.push(...attackRolls);
    if (intent.inspiration && actor.inspiration) {
      const index = attackRolls.reduce((best, item, i) => item.value < attackRolls[best].value ? i : best, 0);
      rerollAttack(actor, attackRolls, index);
      dice.push(attackRolls[index]);
    }
    const natural = (advantage && !disadvantage ? Math.max : Math.min)(...attackRolls.map(item => item.value));
    const score = natural + (spell ? spellAttack(actor) : weaponModifier(actor) + proficiency);
    const defense = armorClass(health);
    if (natural === 1 || natural !== 20 && score < defense) text = `Промах · ${score} против КД ${defense}`;
    else {
      const critical = natural === 20 || Boolean(health.conditions.asleep && close);
      const damage = spell?.damage ?? weapon.damage;
      const total = Math.max(0, (damage ? rollTotal(toss(damage.die, damage.count * (critical ? 2 : 1))) : 1) +
        (spell ? 0 : weaponModifier(actor)));
      hurt(target, health, total);
      text = `${critical ? 'Критическое попадание' : 'Попадание'} · ${total} урона`;
    }
  }
  addLog(table, `${models[unit.model].name} · ${title}. ${text}`);
  return { title, text, dice, piece: unit.id, target: targets[0]?.id, ranged: !spell?.radius && range > 5 };
}
