import { applyCommand, newParty } from './party.ts';
import type { Command, Effect, Intent, Party } from './party.ts';
import { readParty, saveParty } from './party-storage.ts';
import type { Access, Disk, Replica } from './party-storage.ts';

type Person = { id: string; name: string; online: boolean; revision: number };
type Room = { id: string; dm: string; host: string | null; revision: number; generation: number; digest: string | null; people: Person[] };
type Signal = { from: string; generation: number; sdp: RTCSessionDescriptionInit };
type Reply = { identity?: { id: string; token: string }; invite?: string; room: Room; messages?: Signal[]; iceServers?: RTCIceServer[] };
type Wire =
  | { kind: 'command'; command: Command }
  | { kind: 'request' }
  | { kind: 'snapshot' | 'prepare'; replica: Replica }
  | { kind: 'accepted'; id: string; revision: number; effect?: Effect }
  | { kind: 'error'; id: string; text: string };
type Peer = { pc: RTCPeerConnection; channel?: RTCDataChannel;
  chunks: Map<string, { parts: string[]; size: number; count: number }>; created: number };
type Hooks = { state: (replica: Replica, first: boolean) => void; update: () => void; error: (text: string) => void };
const maxMessage = 12_000_000;
const defaultEndpoint = import.meta.env.VITE_SIGNALING_URL || 'http://127.0.0.1:8787/session';
const failure = (error: unknown) => error instanceof Error ? error.message : 'Операция не выполнена.';

export function invitation() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const room = hash.get('room');
  const invite = hash.get('invite');
  const endpoint = hash.get('signal');
  return room && invite && endpoint ? { room, invite, endpoint } : undefined;
}

export function signalingEndpoint(value = defaultEndpoint) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Для внешнего координатора нужен HTTPS.');
  }
  if (url.username || url.password) throw new Error('Укажите адрес координатора без учётных данных.');
  return url.href;
}

async function call(endpoint: string, body: object): Promise<Reply> {
  const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Координатор недоступен.');
  return data;
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export class PartyLink {
  room?: Room;
  access?: Access;
  connected = false;
  busy = false;
  private confirmed?: Replica;
  private pending?: Replica;
  private readonly peers = new Map<string, Peer>();
  private iceServers: RTCIceServer[] = [];
  private epoch = 0;
  private queued?: Command;
  private first = true;
  private write: Promise<void> = Promise.resolve();

  constructor(private readonly hooks: Hooks) {}

  get party() { return this.confirmed?.party; }
  get isDm() { return Boolean(this.access && this.room?.dm === this.access.id); }
  get isHost() { return Boolean(this.access && this.room?.host === this.access.id); }
  get ready() {
    const host = this.room?.host;
    return this.connected && Boolean(host && this.party?.revision === this.room?.revision &&
      (this.isHost || this.peers.get(host)?.channel?.readyState === 'open'));
  }
  get confirmedCopies() {
    return this.room?.people.filter(person => person.online && person.revision === this.room?.revision).length ?? 0;
  }

  private persist() {
    const disk: Disk = { access: this.access!, confirmed: this.confirmed, pending: this.pending };
    const key = this.access!.room;
    this.write = this.write.catch(() => undefined).then(() => saveParty(key, disk));
    return this.write;
  }

  private async begin(access: Access, reply?: Reply, confirmed?: Replica, pending?: Replica) {
    this.close();
    this.access = access;
    this.confirmed = confirmed;
    this.pending = pending;
    this.room = reply?.room;
    this.iceServers = reply?.iceServers ?? [];
    if (reply) await this.persist();
    localStorage.setItem('gran.last-room', access.room);
    if (confirmed) this.accept(confirmed);
    void this.poll(this.epoch);
  }

  async create(endpoint: string, name: string, party: Party) {
    const url = signalingEndpoint(endpoint);
    const result = await call(url, { op: 'create', name });
    const snapshot = newParty(party.world);
    for (const table of Object.values(snapshot.world.tables)) table.owners = {};
    snapshot.undo = party.undo;
    snapshot.redo = party.redo;
    await this.begin({ ...result.identity!, endpoint: url, room: result.room.id, invite: result.invite },
      result, { party: snapshot, digest: null });
  }

  async join(link: NonNullable<ReturnType<typeof invitation>>, name: string) {
    const url = signalingEndpoint(link.endpoint);
    const disk = await readParty<Disk>(link.room);
    if (disk) { await this.restore(link.room); return; }
    const result = await call(url, { op: 'join', room: link.room, invite: link.invite, name });
    await this.begin({ ...result.identity!, endpoint: url, room: link.room, invite: link.invite }, result);
  }

  async restore(room = localStorage.getItem('gran.last-room') ?? '') {
    const disk = room && await readParty<Disk>(room);
    if (!disk) return false;
    await this.begin(disk.access, undefined, disk.confirmed, disk.pending);
    return true;
  }

  copyLink() {
    const { endpoint, room, invite } = this.access!;
    if (!invite) throw new Error('Приглашение недоступно.');
    const url = new URL(location.href);
    url.hash = new URLSearchParams({ room, invite, signal: endpoint }).toString();
    return url.href;
  }

  close() {
    this.epoch++;
    this.resetPeers();
    this.access = this.room = this.confirmed = this.pending = this.queued = undefined;
    this.connected = this.busy = false;
    this.first = true;
    this.hooks.update();
  }

  private resetPeers() {
    for (const peer of this.peers.values()) peer.pc.close();
    this.peers.clear();
  }

  private request(op: string, data: object = {}) {
    const { endpoint, room, token, id } = this.access!;
    return call(endpoint, { ...data, op, room, token, id, generation: this.room?.generation });
  }

  private accept(replica: Replica, renderEffect = false) {
    const changed = this.first || this.confirmed?.party.revision !== replica.party.revision || Boolean(renderEffect);
    this.confirmed = replica;
    if (changed) {
      this.hooks.state(renderEffect ? replica : { party: replica.party, digest: replica.digest }, this.first);
      this.first = false;
    }
    if (this.queued && replica.party.receipts.some(item => item.id === this.queued!.id && item.who === this.access?.id)) {
      this.queued = undefined;
    }
    this.hooks.update();
  }

  private async poll(epoch: number) {
    while (this.access && epoch === this.epoch) {
      try {
        const answer = await this.request('poll', { revision: this.party?.revision ?? -1 });
        if (epoch !== this.epoch) break;
        const old = this.room;
        if (old && (answer.room.generation < old.generation || answer.room.revision < old.revision)) { await wait(850); continue; }
        this.connected = true;
        this.room = answer.room;
        this.iceServers = answer.iceServers ?? this.iceServers;
        if (old?.generation !== this.room.generation || old.host !== this.room.host) this.resetPeers();
        if (this.pending && this.pending.party.revision === this.room.revision && this.pending.digest === this.room.digest) {
          const replica = this.pending;
          this.pending = undefined;
          this.accept(replica, true);
          await this.persist();
        }
        if (!this.room.host && this.party?.revision === this.room.revision && this.confirmed?.digest === this.room.digest) {
          await this.request('claim', { revision: this.party.revision }).catch(() => undefined);
        }
        if (old?.generation !== this.room.generation && this.isHost && this.queued) {
          this.queued = undefined;
          this.hooks.error('Повторите действие, оставшееся без подтверждения.');
        }
        if (this.room.host && !this.isHost) {
          const host = this.room.host;
          const peer = this.peers.get(host);
          if (!peer || peer.channel?.readyState !== 'open' && Date.now() - peer.created > 8000) {
            peer?.pc.close();
            void this.offer(host, epoch, this.room.generation);
          } else if (peer.channel?.readyState === 'open' && this.party?.revision !== this.room.revision) {
            void this.send(host, { kind: 'request' }).catch(() => undefined);
          }
        }
        for (const signal of answer.messages ?? []) void this.signal(signal, epoch).catch(() => undefined);
        this.hooks.update();
      } catch {
        if (epoch !== this.epoch) break;
        this.connected = false;
        this.hooks.update();
      }
      await wait(850);
    }
  }

  private createPeer(id: string) {
    this.peers.get(id)?.pc.close();
    const peer: Peer = { pc: new RTCPeerConnection({ iceServers: this.iceServers }), created: Date.now(), chunks: new Map() };
    this.peers.set(id, peer);
    peer.pc.ondatachannel = event => this.attach(id, peer, event.channel);
    return peer;
  }

  private async sendDescription(id: string, peer: Peer, description: RTCSessionDescriptionInit, epoch: number, generation: number) {
    await peer.pc.setLocalDescription(description);
    if (peer.pc.iceGatheringState !== 'complete') {
      await new Promise<void>(resolve => {
        const complete = () => { peer.pc.removeEventListener('icegatheringstatechange', check); resolve(); };
        const check = () => { if (peer.pc.iceGatheringState === 'complete') complete(); };
        peer.pc.addEventListener('icegatheringstatechange', check);
        setTimeout(complete, 4000);
      });
    }
    if (epoch !== this.epoch || generation !== this.room?.generation || this.peers.get(id) !== peer) return;
    await this.request('signal', { to: id, sdp: peer.pc.localDescription });
  }

  private async offer(host: string, epoch: number, generation: number) {
    try {
      const peer = this.createPeer(host);
      this.attach(host, peer, peer.pc.createDataChannel('gran'));
      await this.sendDescription(host, peer, await peer.pc.createOffer(), epoch, generation);
    } catch { /* The lease poll retries connection setup. */ }
  }

  private async signal(message: Signal, epoch: number) {
    if (message.generation !== this.room?.generation) return;
    if (message.sdp.type === 'offer' && this.isHost) {
      const peer = this.createPeer(message.from);
      await peer.pc.setRemoteDescription(message.sdp);
      await this.sendDescription(message.from, peer, await peer.pc.createAnswer(), epoch, message.generation);
    } else if (message.sdp.type === 'answer' && this.room.host === message.from) {
      await this.peers.get(message.from)?.pc.setRemoteDescription(message.sdp);
    }
  }

  private attach(id: string, peer: Peer, channel: RTCDataChannel) {
    peer.channel = channel;
    channel.onopen = () => {
      if (this.peers.get(id) !== peer) return;
      if (this.isHost && this.confirmed) void this.send(id, { kind: 'snapshot', replica: this.confirmed }).catch(() => undefined);
      else if (this.queued) void this.send(id, { kind: 'command', command: this.queued }).catch(() => undefined);
      this.hooks.update();
    };
    channel.onclose = () => { if (this.peers.get(id) === peer) this.hooks.update(); };
    channel.onmessage = event => {
      if (this.peers.get(id) !== peer || typeof event.data !== 'string' || event.data.length > 13000) return;
      try {
        const [messageId, index, total, text] = JSON.parse(event.data) as [string, number, number, string];
        if (typeof messageId !== 'string' || !Number.isInteger(total) || total < 1 || total > Math.ceil(maxMessage / 5000) ||
            !Number.isInteger(index) || index < 0 || index >= total || typeof text !== 'string') return;
        if (!peer.chunks.has(messageId)) {
          if (peer.chunks.size >= 8) return;
          peer.chunks.set(messageId, { parts: new Array(total), size: 0, count: 0 });
        }
        const packet = peer.chunks.get(messageId)!;
        if (packet.parts.length !== total || packet.parts[index] !== undefined) return;
        packet.parts[index] = text;
        packet.count++;
        packet.size += text.length;
        if (packet.size > maxMessage) { peer.chunks.delete(messageId); return; }
        if (packet.count === total) {
          peer.chunks.delete(messageId);
          const { generation, wire } = JSON.parse(packet.parts.join('')) as { generation: number; wire: Wire };
          if (generation === this.room?.generation) void this.receive(id, wire).catch(error => this.hooks.error(failure(error)));
        }
      } catch { /* Ignore incomplete or malformed channel messages. */ }
    };
  }

  private async send(id: string, wire: Wire) {
    const channel = this.peers.get(id)?.channel;
    if (!channel || channel.readyState !== 'open') return;
    const payload = JSON.stringify({ generation: this.room!.generation, wire });
    if (payload.length > maxMessage) throw new Error('Снимок партии превышает допустимый размер.');
    const key = crypto.randomUUID();
    const size = 5000;
    const total = Math.ceil(payload.length / size);
    for (let index = 0; index < total; index++) {
      while (channel.bufferedAmount > 480_000 && channel.readyState === 'open') await wait(30);
      if (channel.readyState !== 'open') return;
      channel.send(JSON.stringify([key, index, total, payload.slice(index * size, (index + 1) * size)]));
    }
  }

  private async receive(id: string, wire: Wire) {
    const room = this.room;
    if (!room || !this.access || !wire) return;
    if (this.isHost) {
      if (wire.kind === 'request' && this.confirmed) await this.send(id, { kind: 'snapshot', replica: this.confirmed });
      if (wire.kind === 'command') await this.execute(id, wire.command);
      return;
    }
    if (room.host !== id) return;
    if (wire.kind === 'error' || wire.kind === 'accepted') {
      if (wire.id === this.queued?.id) {
        this.queued = undefined;
        if (wire.kind === 'error') this.hooks.error(wire.text);
        this.hooks.update();
      }
      return;
    }
    if (wire.kind !== 'prepare' && wire.kind !== 'snapshot') return;
    const replica = wire.replica;
    if (replica.party.version !== 1) return;
    if (wire.kind === 'snapshot') {
      if (replica.party.revision !== room.revision || replica.digest !== room.digest) return;
      this.accept(replica, false);
      await this.persist();
    } else if (replica.party.revision === room.revision + 1 && typeof replica.digest === 'string') {
      this.pending = replica;
      await this.persist();
      if (room.generation === this.room?.generation && this.access) await this.request('ack', {
        revision: replica.party.revision, digest: replica.digest,
      }).catch(() => undefined);
    }
  }

  submit(intent: Intent) {
    if (!this.ready || this.queued || this.busy) return this.hooks.error('Дождитесь синхронизации с хостом.');
    const command: Command = { id: crypto.randomUUID(), base: this.party!.revision, intent };
    if (this.isHost) void this.execute(this.access!.id, command);
    else {
      const host = this.room!.host!;
      if (this.peers.get(host)?.channel?.readyState !== 'open') return this.hooks.error('Переподключение к хосту…');
      this.queued = command;
      this.hooks.update();
      void this.send(host, { kind: 'command', command }).catch(error => this.hooks.error(failure(error)));
    }
  }

  private async execute(who: string, command: Command) {
    const me = this.access!.id;
    const rejected = async (text: string) => {
      if (who === me) this.hooks.error(text);
      else if (typeof command?.id === 'string') await this.send(who, { kind: 'error', id: command.id, text });
    };
    if (!this.isHost || !this.ready || this.busy) return rejected('Хост завершает синхронизацию. Повторите действие.');
    const epoch = this.epoch;
    const generation = this.room!.generation;
    this.busy = true;
    this.hooks.update();
    try {
      const room = this.room!;
      const result = applyCommand(this.party!, command, { dm: room.dm, who, members: new Set(room.people.map(person => person.id)) });
      if (result.duplicate) {
        if (who !== me) await this.send(who, { kind: 'accepted', id: command.id,
          revision: result.duplicate.revision, effect: result.duplicate.effect });
        return;
      }
      const replica: Replica = { party: result.party, effect: result.effect, digest: crypto.randomUUID(), request: command.id };
      if (JSON.stringify(replica).length > maxMessage - 512) throw new Error('Слишком большой снимок партии.');
      this.pending = replica;
      await this.persist();
      const stamp = { revision: replica.party.revision, digest: replica.digest };
      const until = Date.now() + 20_000;
      const delivered = new Map<string, RTCDataChannel>();
      while (epoch === this.epoch && this.room?.generation === generation && this.isHost && Date.now() < until) {
        if (this.party?.revision === stamp.revision) return;
        try {
          await this.request('ack', stamp);
          const targets = this.room.people.filter(person => person.online && person.id !== me);
          await Promise.all(targets.map(async ({ id }) => {
            const channel = this.peers.get(id)?.channel;
            if (channel?.readyState !== 'open' || delivered.get(id) === channel) return;
            await this.send(id, { kind: 'prepare', replica });
            delivered.set(id, channel);
          }));
          const reply = await this.request('commit', stamp);
          if (epoch !== this.epoch) return;
          this.room = reply.room;
          this.pending = undefined;
          if (this.party?.revision !== stamp.revision) this.accept(replica, true);
          await this.persist();
          return;
        } catch { await wait(700); }
      }
      if (this.party?.revision !== stamp.revision) {
        if (epoch === this.epoch && this.room?.generation === generation && this.isHost) {
          await this.request('cancel', stamp).catch(() => undefined);
          if (this.pending?.digest === stamp.digest) { this.pending = undefined; await this.persist(); }
        }
        await rejected('Действие не подтверждено. После переподключения повторите его.');
      }
    } catch (error) { await rejected(failure(error)); }
    finally {
      if (epoch === this.epoch) {
        this.busy = false;
        this.hooks.update();
      }
    }
  }

  async transfer(id: string) {
    if (!this.isDm || !this.ready || this.busy) throw new Error('Передача хоста сейчас недоступна.');
    await this.request('transfer', { to: id, revision: this.party!.revision });
  }
}
