import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const timeout = 12_000;
const secret = () => randomBytes(24).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const valid = (value, max = 120) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

export function coordinator({ filename, now = Date.now, iceServers = [{ urls: 'stun:stun.l.google.com:19302' }] } = {}) {
  const rooms = new Map(filename && existsSync(filename) ? JSON.parse(readFileSync(filename, 'utf8')) : []);
  function admit(room, name, revision) {
    if (!valid(name, 40)) fail(400, 'Введите имя до 40 символов.');
    if (room.people.length >= 24) fail(409, 'Комната заполнена.');
    const token = secret();
    const id = secret();
    room.people.push({ id, name: name.trim(), key: hash(token), seen: now(), revision, prepared: null, inbox: [] });
    return { id, token };
  }
  const online = person => person.seen + timeout > now();
  const describe = room => ({
    id: room.id, dm: room.dm, host: room.lease > now() ? room.host : null,
    generation: room.generation, revision: room.revision, digest: room.digest ?? null,
    people: room.people.map(({ id, name, seen, revision }) => ({ id, name, online: seen + timeout > now(), revision })),
  });
  const save = () => {
    if (!filename) return;
    writeFileSync(filename + '.tmp', JSON.stringify([...rooms]), { mode: 0o600 });
    renameSync(filename + '.tmp', filename);
  };
  return function apply(body) {
    if (!body || typeof body !== 'object') fail(400, 'Неверный запрос.');
    if (body.op === 'create') {
      const invite = secret();
      const room = { id: secret(), invite: hash(invite), people: [], generation: 1, revision: 0, lease: now() + timeout };
      const identity = admit(room, body.name, 0);
      room.dm = room.host = identity.id;
      rooms.set(room.id, room);
      save();
      return { identity, invite, room: describe(room), iceServers };
    }
    const room = rooms.get(body.room);
    if (!room) fail(404, 'Комната не найдена.');
    if (body.op === 'join') {
      if (!valid(body.invite) || hash(body.invite) !== room.invite) fail(403, 'Приглашение недействительно.');
      const identity = admit(room, body.name, -1);
      save();
      return { identity, room: describe(room), iceServers };
    }
    const caller = valid(body.token) && room.people.find(person => person.id === body.id && person.key === hash(body.token));
    if (!caller) fail(403, 'Удостоверение сессии недействительно.');
    if (body.op === 'poll') {
      const resumed = !online(caller);
      caller.seen = now();
      if (resumed) caller.prepared = null;
      if (body.revision === room.revision || body.revision === -1) caller.revision = body.revision;
      if (caller.id === room.host && room.lease > now()) room.lease = now() + timeout;
      const result = { room: describe(room), messages: caller.inbox.splice(0), iceServers };
      save();
      return result;
    }
    if (body.generation !== room.generation) fail(409, 'Поколение хоста изменилось.');
    const host = caller.id === room.host && room.lease > now();
    if (body.op === 'signal') {
      const recipient = room.people.find(person => person.id === body.to);
      if (!recipient || room.lease <= now() || (caller.id !== room.host && recipient.id !== room.host) ||
          !['offer', 'answer'].includes(body.sdp?.type) || !valid(body.sdp.sdp, 65_536)) fail(400, 'Неверный сигнал.');
      recipient.inbox = recipient.inbox.filter(message => message.from !== caller.id);
      recipient.inbox.push({ from: caller.id, generation: room.generation, sdp: body.sdp });
    } else if (body.op === 'ack') {
      if (body.revision !== room.revision + 1 || !valid(body.digest)) fail(409, 'Реплика устарела.');
      caller.prepared = [body.revision, body.digest];
    } else if (body.op === 'commit') {
      if (!host) fail(403, 'Требуется действующий хост.');
      if (body.revision !== room.revision + 1 || !valid(body.digest)) fail(409, 'Ревизия изменилась.');
      const active = room.people.filter(person => person.id === caller.id || (online(person) && person.revision === room.revision));
      if (!active.every(person => person.prepared?.[0] === body.revision && person.prepared[1] === body.digest)) {
        fail(409, 'Ожидается запись реплики.');
      }
      room.revision = body.revision;
      room.digest = body.digest;
      for (const person of active) {
        person.revision = body.revision;
        person.prepared = null;
      }
    } else if (body.op === 'cancel') {
      if (!host) fail(403, 'Требуется действующий хост.');
      for (const person of room.people) {
        if (person.prepared?.[0] === body.revision && person.prepared[1] === body.digest) person.prepared = null;
      }
    } else if (body.op === 'transfer' || body.op === 'claim') {
      const target = body.op === 'claim' ? caller : room.people.find(person => person.id === body.to);
      if (body.op === 'claim' ? room.lease > now() : caller.id !== room.dm || room.lease <= now() ||
          room.people.find(person => person.id === room.host)?.prepared) fail(403, 'Передача хоста недоступна.');
      if (!target || !online(target) || body.revision !== room.revision || target.revision !== room.revision) {
        fail(409, 'Нужна актуальная записанная копия.');
      }
      room.host = target.id;
      room.generation++;
      room.lease = now() + timeout;
      for (const person of room.people) {
        person.inbox = [];
        person.prepared = null;
      }
    } else fail(400, 'Неизвестная операция.');
    save();
    return { room: describe(room) };
  };
}

export function serve(apply, origin = '*') {
  return createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    if (req.method !== 'POST' || req.url !== '/session') { res.writeHead(404).end('{}'); return; }
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 90_000) fail(413, 'Слишком большой запрос.');
      }
      res.end(JSON.stringify(apply(JSON.parse(raw))));
    } catch (error) {
      const status = error.status ?? (error instanceof SyntaxError ? 400 : 500);
      res.writeHead(status).end(JSON.stringify({ error: status === 500 ? 'Координатор недоступен.' : error.message }));
    }
  });
}

if (process.argv[1] && process.argv[1].replaceAll('\\', '/').endsWith('/signaling.mjs')) {
  const { PORT, SIGNALING_DB, SIGNALING_ORIGIN, ICE_SERVERS_JSON } = process.env;
  const apply = coordinator({ filename: SIGNALING_DB ?? '.signaling-rooms.json',
    iceServers: ICE_SERVERS_JSON ? JSON.parse(ICE_SERVERS_JSON) : undefined });
  serve(apply, SIGNALING_ORIGIN).listen(Number(PORT ?? 8787), () => console.log('Signaling ready'));
}
