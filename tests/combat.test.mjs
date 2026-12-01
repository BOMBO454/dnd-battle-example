import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceTurn, applyCondition, areaAt, armorClass, beginTurn, endTurn, equipWeapon, expireFaith, feetBetween, lineOpen, makeActor,
  receiveDamage, rerollAttack, roll, sortInitiative, spendMovement, spellDifficulty, weaponModifier,
} from '../.test-dist/combat.js';
import { cellsFor, movementRange, placementKey } from '../.test-dist/board.js';
import { blocksMovement, blocksSight } from '../.test-dist/models/catalog.js';

test('sleep expires after two turns or on damage and leaves the target prone', () => {
  const actor = makeActor('ogre');
  applyCondition(actor, 'asleep', 'mage');
  endTurn(actor);
  assert.equal(actor.conditions.asleep.remaining, 1);
  endTurn(actor);
  assert.equal(actor.conditions.asleep, undefined);
  assert.ok(actor.conditions.prone);
  applyCondition(actor, 'asleep', 'mage');
  receiveDamage(actor, 1);
  assert.equal(actor.conditions.asleep, undefined);
  assert.ok(actor.conditions.prone);
  applyCondition(actor, 'frightened', 'mage');
  assert.equal(actor.conditions.frightened.source, 'mage');
});

test('inspiration replaces only the chosen d20, even when the new result is worse', () => {
  const actor = makeActor('warrior');
  const dice = [{ die: 20, value: 17 }, { die: 20, value: 8 }];
  assert.equal(rerollAttack(actor, dice, 0, { die: 20, value: 1 }), true);
  assert.deepEqual(dice.map(die => die.value), [1, 8]);
  assert.equal(actor.inspiration, false);
  assert.equal(rerollAttack(actor, dice, 1, { die: 20, value: 20 }), false);
});

test('a unit can move on both sides of an action and cannot overspend movement', () => {
  const fighter = makeActor('warrior');
  beginTurn(fighter);
  assert.equal(spendMovement(fighter, 10), true);
  fighter.action = false;
  assert.equal(spendMovement(fighter, 15), true);
  assert.equal(spendMovement(fighter, 10), false);
  assert.equal(fighter.movement, 5);
  assert.equal(fighter.action, false);
  const from = { q: 0, r: 0 };
  const paths = movementRange(from, { occupied: new Set(), walls: new Set() }, {}, new Set(), fighter.movement);
  assert.equal(paths.get('1,0').cost, 5);
  assert.equal(paths.has('2,0'), false);
});

test('equipment changes AC, and a two-handed weapon unequips a shield', () => {
  const fighter = makeActor('warrior');
  assert.equal(armorClass(fighter), 18);
  assert.equal(weaponModifier(fighter), 3);
  equipWeapon(fighter, 'bow');
  assert.equal(fighter.shield, false);
  assert.equal(armorClass(fighter), 16);
  assert.equal(weaponModifier(fighter), 1);
  fighter.armor = 'leather';
  assert.equal(armorClass(fighter), 12);
  equipWeapon(fighter, 'club');
  assert.equal(fighter.weapon, 'bow');
  assert.equal(spellDifficulty(makeActor('mage')), 13);
});

test('initiative uses Dexterity to break ties and skips inactive units between rounds', () => {
  const encounter = { round: 1, active: 'ranger', order: sortInitiative([
    { id: 'fighter', dex: 1, score: 11 },
    { id: 'ranger', dex: 3, score: 15 },
    { id: 'mage', dex: 2, score: 15 },
  ]) };
  assert.deepEqual(encounter.order.map(item => item.id), ['ranger', 'mage', 'fighter']);
  const eligible = id => id !== 'mage';
  assert.equal(advanceTurn(encounter, eligible), 'fighter');
  assert.equal(advanceTurn(encounter, eligible), 'ranger');
  assert.equal(encounter.round, 2);
  assert.equal(advanceTurn(encounter, () => false), undefined);
});

test('spell area and visibility use hex distance and stop at solid edges', () => {
  const from = { q: 0, r: 0 };
  const next = { q: 1, r: 0 };
  const wall = placementKey({ kind: 'edge', edge: { hex: from, side: 0 } });
  const walls = new Set([wall]);
  assert.equal(feetBetween(from, next), 5);
  assert.equal(lineOpen(from, next, walls), false);
  assert.equal(lineOpen(next, from, walls), false);
  assert.equal(lineOpen(from, next, new Set()), true);
  assert.equal(areaAt(from, 10, cellsFor(4), new Set()).length, 19);
  assert.equal(areaAt(from, 10, cellsFor(4), walls).some(hex => hex.q === 1 && hex.r === 0), false);
  for (const a of cellsFor(6)) for (const b of cellsFor(6)) lineOpen(a, b, walls);
});

test('fences stop walking but leave sight open, and figures do not block sight', () => {
  const origin = { q: 0, r: 0 };
  const target = { q: 2, r: 0 };
  const edge = placementKey({ kind: 'edge', edge: { hex: origin, side: 0 } });
  assert.equal(blocksMovement('fence'), true);
  assert.equal(blocksSight('fence'), false);
  const forFence = new Set(blocksSight('fence') ? [edge] : []);
  assert.equal(lineOpen(origin, target, forFence), true);
  assert.equal(movementRange(origin, { occupied: new Set(), walls: new Set([edge]) }, {}, new Set()).get('1,0').cost, 10);
  assert.equal(blocksSight('warrior'), false);
  assert.equal(blocksSight('goblin'), false);
  assert.equal(blocksSight('lowWall'), true);
  assert.equal(blocksSight('highWall'), true);
});

test('cold reduces the next turn movement and dice stay within their sides', () => {
  const mage = makeActor('mage');
  mage.slowed = mage.dodging = true;
  beginTurn(mage);
  assert.equal(mage.movement, 20);
  assert.equal(mage.turnSpeed, 20);
  assert.equal(mage.dodging, false);
  beginTurn(mage);
  assert.equal(mage.movement, 30);
  for (const sides of [4, 6, 8, 10, 12, 20]) {
    assert(roll(sides, 30).every(result => result.die === sides && result.value >= 1 && result.value <= sides));
  }
});

test('shield of faith grants two AC and expires on the caster countdown', () => {
  const fighter = makeActor('warrior');
  fighter.faith = { caster: 'winged', remaining: 2 };
  assert.equal(armorClass(fighter), 20);
  expireFaith([fighter], 'other', true);
  assert.equal(fighter.faith.remaining, 2);
  expireFaith([fighter], 'winged', true);
  assert.equal(fighter.faith.remaining, 1);
  expireFaith([fighter], 'winged', true);
  assert.equal(armorClass(fighter), 18);
});

test('raised ground blocks a level line of sight and is included in a vertical spell cylinder', () => {
  const from = { q: -1, r: 0 };
  const target = { q: 1, r: 0 };
  const high = { q: 0, r: 0 };
  const elevations = new Map([['0,0', 10]]);
  assert.equal(lineOpen(from, target, new Set(), elevations), false);
  assert.equal(areaAt(from, 10, [from, high], new Set(), elevations).length, 1);
  assert.equal(areaAt(from, 10, [from, high], new Set(), elevations, 40).length, 2);
});
