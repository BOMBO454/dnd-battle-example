import { models } from './models/catalog';
import { newParty, tableFor } from './party';
import type { Party } from './party';
import { invitation, PartyLink, signalingEndpoint } from './party-link';
import { localParty, readParty, saveParty } from './party-storage';

export const sessionPanelMarkup = `
  <aside class="sidebar island session-panel" id="session-panel" aria-label="Сессия" hidden>
    <header class="library-heading"><h2>Сессия</h2><button class="tool" id="session-close" aria-label="Закрыть сессию">×</button></header>
    <p id="session-connection" role="status"></p>
    <form id="session-entry">
      <label>Имя <input id="session-name" maxlength="40" required autocomplete="nickname"></label>
      <label id="session-endpoint-label">Координатор <input id="session-endpoint" type="url" required></label>
      <button class="tool" id="session-create">Создать сессию</button>
      <button class="tool" type="button" id="session-restore">Восстановить</button>
    </form>
    <div id="session-live" hidden>
      <label id="session-invite-label">Приглашение <input id="session-invite" readonly></label>
      <div class="session-buttons">
        <button class="tool" id="session-copy">Копировать ссылку</button>
        <button class="tool" id="session-leave">Выйти</button>
      </div>
      <ul id="session-roster"></ul>
    </div>
    <div class="session-buttons" id="session-history">
      <button class="tool" id="session-undo">Отменить</button><button class="tool" id="session-redo">Вернуть</button>
      <button class="tool" id="session-export">Экспорт JSON</button>
      <button class="tool" id="session-import">Импорт JSON</button><input id="session-file" type="file" accept=".json,application/json" hidden>
    </div>
  </aside>`;

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => byId<HTMLButtonElement>(id);

function option(value: string, label: string) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  return item;
}

export function mountSession(place: {
  current: () => Party; load: (party: Party) => void; update: () => void; open: () => void; close: () => void;
  ready: () => boolean;
}, link: PartyLink) {
  const entry = byId<HTMLFormElement>('session-entry');
  const status = byId('session-connection');
  const endpoint = byId<HTMLInputElement>('session-endpoint');
  const name = byId<HTMLInputElement>('session-name');
  const field = byId<HTMLInputElement>('session-invite');
  const roster = byId('session-roster');
  const file = byId<HTMLInputElement>('session-file');
  const invitationData = invitation();
  endpoint.value = signalingEndpoint();
  let error = '';
  let running = false;
  let rows = '';

  function report(message: string) {
    error = message;
    render();
  }

  function render() {
    const active = Boolean(link.access);
    const party = link.party;
    entry.hidden = active;
    byId('session-live').hidden = !active;
    button('session-create').disabled = running || !place.ready();
    status.textContent = error || (!active ? 'Создайте сессию или восстановите сохранённую.' :
      !link.ready ? 'Переподключение · общий стол приостановлен.' :
      `Ревизия ${party?.revision ?? 0}${link.confirmedCopies < 2 ? ' · автоматическое восстановление пока недоступно' : ''}`);
    const dm = !active || link.isDm;
    byId('session-history').hidden = !dm;
    button('session-undo').disabled = !link.ready || !link.isDm || link.busy || !party?.undo.length;
    button('session-redo').disabled = !link.ready || !link.isDm || link.busy || !party?.redo.length;
    button('session-export').disabled = !place.ready() || active && (!party || !dm);
    button('session-import').disabled = active || running;
    if (!active) { rows = ''; roster.replaceChildren(); return; }
    if (link.access?.invite && field.value === '') field.value = link.copyLink();
    const ownerOptions = party ? tableFor(party.world) : undefined;
    const stamp = JSON.stringify([link.room, ownerOptions?.owners, ownerOptions?.pieces.map(piece => piece.id), dm, link.busy, link.ready]);
    if (rows === stamp) return;
    rows = stamp;
    roster.replaceChildren();
    for (const person of link.room?.people ?? []) {
      const item = document.createElement('li');
      const label = document.createElement('strong');
      label.textContent = person.name;
      const tags = document.createElement('small');
      tags.textContent = [person.online ? 'В сети' : 'Нет связи', person.id === link.room?.dm && 'ДМ',
        person.id === link.room?.host && 'Хост'].filter(Boolean).join(' · ');
      item.append(label, tags);
      if (dm && ownerOptions) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', `Герой участника ${person.name}`);
        select.dataset.member = person.id;
        select.append(option('', 'Герой не назначен'));
        for (const hero of ownerOptions.pieces.filter(piece => models[piece.model].category === 'hero')) {
          const item = option(hero.id, `${models[hero.model].name} · ${hero.id}`);
          item.disabled = Object.entries(ownerOptions.owners).some(([member, id]) => id === hero.id && member !== person.id);
          select.append(item);
        }
        select.value = ownerOptions.owners[person.id] ?? '';
        select.disabled = !link.ready || link.busy;
        item.append(select);
        if (person.online && person.id !== link.room?.host && person.revision === link.room?.revision) {
          const grant = document.createElement('button');
          grant.className = 'tool';
          grant.type = 'button';
          grant.dataset.host = person.id;
          grant.textContent = 'Передать хост';
          grant.disabled = link.busy || !link.ready;
          item.append(grant);
        }
      } else {
        const hero = ownerOptions?.pieces.find(piece => piece.id === ownerOptions.owners[person.id]);
        const detail = document.createElement('span');
        detail.textContent = hero ? models[hero.model].name : 'Герой не назначен';
        item.append(detail);
      }
      roster.append(item);
    }
  }

  async function run(work: () => Promise<void>) {
    if (running) return;
    running = true;
    error = '';
    render();
    try { await work(); }
    catch (cause) { error = cause instanceof Error ? cause.message : 'Операция не выполнена.'; }
    finally { running = false; render(); place.update(); }
  }

  if (invitationData) {
    byId('session-endpoint-label').hidden = true;
    endpoint.required = false;
    button('session-create').textContent = 'Войти в сессию';
    place.open();
  }
  entry.onsubmit = event => {
    event.preventDefault();
    void run(async () => {
      if (invitationData) await link.join(invitationData, name.value);
      else await link.create(endpoint.value, name.value, place.current());
      field.value = link.copyLink();
    });
  };
  button('session-restore').onclick = () => void run(async () => {
    if (await link.restore(invitationData?.room)) { field.value = link.copyLink(); return; }
    const saved = await readParty<Party>(localParty);
    if (!saved) throw new Error('В этом браузере пока нет сохранённой партии.');
    place.load(saved);
  });
  button('session-close').onclick = place.close;
  button('session-leave').onclick = () => {
    const last = link.party;
    link.close();
    field.value = '';
    if (last) place.load(last);
    if (invitationData) history.replaceState(null, '', location.pathname + location.search);
  };
  button('session-copy').onclick = () => void run(async () => {
    field.value = link.copyLink();
    field.select();
    await navigator.clipboard.writeText(field.value).catch(() => undefined);
  });
  roster.onchange = event => {
    const select = event.target as HTMLSelectElement;
    if (select.dataset.member) {
      error = '';
      link.submit({ kind: 'assign', member: select.dataset.member, piece: select.value || undefined });
    }
  };
  roster.onclick = event => {
    const id = (event.target as Element).closest<HTMLElement>('[data-host]')?.dataset.host;
    if (id) void run(() => link.transfer(id));
  };
  function historyAction(kind: 'undo' | 'redo') { error = ''; link.submit({ kind }); }
  button('session-undo').onclick = () => historyAction('undo');
  button('session-redo').onclick = () => historyAction('redo');
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || !event.ctrlKey || event.altKey || !link.isDm ||
      (event.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    historyAction(key === 'y' || event.shiftKey ? 'redo' : 'undo');
  });
  button('session-export').onclick = () => {
    const saved = link.party ?? place.current();
    const url = URL.createObjectURL(new Blob([JSON.stringify(saved)], { type: 'application/json' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'gran-party.json';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (!link.access) void saveParty(localParty, saved).catch(() => undefined);
  };
  button('session-import').onclick = () => file.click();
  file.onchange = () => void run(async () => {
    const source = file.files?.[0];
    file.value = '';
    if (!source || source.size > 12_000_000) throw new Error('Выберите JSON-файл партии размером до 12 МБ.');
    const data = JSON.parse(await source.text()) as Party;
    if (data.version !== 1 || !Number.isSafeInteger(data.revision) || !Array.isArray(data.undo) || !Array.isArray(data.redo) ||
      !Array.isArray(data.receipts) || !data.world?.tables || !Object.hasOwn(data.world.tables, data.world.scene) ||
      !Object.values(data.world.tables).every(table => Array.isArray(table.pieces) && table.floors?.[1] &&
        Array.isArray(table.log) && table.actors && table.owners && table.pieces.every(piece => Object.hasOwn(models, piece.model)))) {
      throw new Error('Файл не является сохранением «Грани» версии 1.');
    }
    const imported = newParty(data.world);
    imported.undo = data.undo;
    imported.redo = data.redo;
    await saveParty(localParty, imported);
    place.load(imported);
  });
  render();
  return { render, report };
}
