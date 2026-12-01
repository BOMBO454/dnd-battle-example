import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand, newParty, newWorld, tableFor } from '../.test-dist/party.js';
import { coordinator } from '../scripts/signaling.mjs';

const members = new Set(['dm', 'guest']);
const rules = who => ({ who, dm: 'dm', members });
const play = (party, intent, who = 'dm', id = `command-${party.revision}`) =>
  applyCommand(party, { id, base: party.revision, intent }, rules(who));

test('only the DM assigns a hero and the host validates ownership, revisions and terrain edits', () => {
  const starting = newParty(newWorld('courtyard'));
  const move = { kind: 'move', id: 'initial-0', travel: 'walk', hex: { q: 0, r: 0 } };
  assert.throws(() => play(starting, move, 'guest'), /закреплён/);
  const { party } = play(starting, { kind: 'assign', member: 'guest', piece: 'initial-0' });
  assert.equal(party.undo.length, 0);
  assert.throws(() => play(party, { kind: 'assign', member: 'dm', piece: 'initial-0' }), /игрок/);
  assert.throws(() => play(party, { kind: 'terrain', floor: 1, hex: { q: 0, r: 0 }, tool: 'raise' }, 'guest'), /только ДМ/);
  const accepted = play(party, move, 'guest', 'fixed-request');
  assert.deepEqual(tableFor(accepted.party.world).pieces[0].placement.hex, move.hex);
  const repeated = play(accepted.party, move, 'guest', 'fixed-request');
  assert.equal(repeated.duplicate.revision, accepted.party.revision);
  assert.deepEqual(repeated.effect, accepted.effect);
  assert.throws(() => applyCommand(accepted.party, { id: 'stale-request', base: 0, intent: move }, rules('guest')), /устарела/);
});

test('undo and redo restore attack and turn state, including the original dice and the log', () => {
  let party = newParty(newWorld('courtyard'));
  const table = tableFor(party.world);
  party = play(party, { kind: 'assign', member: 'guest', piece: 'initial-0' }).party;
  const attack = play(party, { kind: 'attack', id: 'initial-0', target: 'initial-1' }, 'guest');
  assert.ok(attack.effect.dice.length > 0);
  const started = play(attack.party, { kind: 'turn', action: 'start' });
  const advanced = play(started.party, { kind: 'turn', action: 'next' });
  let undone = play(advanced.party, { kind: 'undo' }).party;
  assert.deepEqual(undone.world, started.party.world);
  undone = play(undone, { kind: 'undo' }).party;
  assert.deepEqual(undone.world, attack.party.world);
  undone = play(undone, { kind: 'undo' }).party;
  assert.deepEqual(tableFor(undone.world).log, table.log);
  const redone = play(undone, { kind: 'redo' });
  assert.deepEqual(redone.party.world, attack.party.world);
  assert.deepEqual(redone.effect.dice, attack.effect.dice);
  assert.equal(play(redone.party, { kind: 'fog', value: true }).party.redo.length, 0);
});

test('signaling confirms durable replicas before commit, preserves the DM and fences stale hosts', () => {
  let clock = 0;
  const apply = coordinator({ now: () => clock, iceServers: [] });
  const host = apply({ op: 'create', name: 'Same' });
  const room = host.room.id;
  const dm = host.identity;
  assert.throws(() => apply({ op: 'join', room, invite: 'invalid', name: 'Same' }), /Приглашение/);
  const guest = apply({ op: 'join', room, invite: host.invite, name: 'Same' }).identity;
  const send = (identity, op, data = {}, generation = 1) => apply({ op, room, ...identity, generation, ...data });
  assert.throws(() => send({ ...dm, token: guest.token }, 'poll'), /Удостоверение/);
  send(guest, 'poll', { revision: 0 });
  const next = { revision: 1, digest: 'first-replica' };
  send(dm, 'ack', next);
  assert.throws(() => send(dm, 'commit', next), /реплики/);
  send(guest, 'ack', next);
  assert.equal(send(dm, 'commit', next).room.revision, 1);
  const transfer = send(dm, 'transfer', { to: guest.id, revision: 1 }).room;
  assert.equal(transfer.host, guest.id);
  assert.equal(transfer.dm, dm.id);
  assert.throws(() => send(dm, 'commit', { revision: 2, digest: 'outdated' }), /Поколение/);
  clock = 12_001;
  send(dm, 'poll', { revision: 1 });
  const recovered = send(dm, 'claim', { revision: 1 }, 2).room;
  assert.equal(recovered.host, dm.id);
  assert.equal(recovered.generation, 3);
  assert.equal(recovered.revision, 1);
});
