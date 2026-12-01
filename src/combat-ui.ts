import { armor, armorClass, conditionLabels, modifier, proficiency, spellDifficulty, spells, weaponModifier, weapons } from './combat';
import type { Actor, Condition, Spell } from './combat';
import { floorStairCost } from './layout';
import type { Floor } from './layout';

export const initiativePanel = `
  <section id="initiative-panel" class="initiative-panel island" aria-label="Трекер инициативы" hidden>
    <header class="combat-heading"><h2>Инициатива</h2><span id="round-label"></span></header>
    <div id="initiative-buttons" class="combat-buttons"></div>
    <ol id="initiative-order"></ol>
    <div class="combat-utilities">
      <div class="manual-roll">
        <select id="manual-die" aria-label="Тип кубика">
          <option value="20">d20</option><option value="12">d12</option><option value="10">d10</option><option value="8">d8</option><option value="6">d6</option><option value="4">d4</option>
        </select>
        <button type="button" class="tool" id="manual-roll">Бросить</button>
      </div>
    </div>
  </section>`;

export const combatPanels = `
  <button type="button" id="combat-log-toggle" class="tool island combat-log-toggle" aria-controls="log-panel" aria-expanded="false">Журнал действий</button>
  <section id="log-panel" class="island log-panel" aria-label="Журнал действий" hidden>
    <h2>Журнал действий</h2><ul id="combat-log"></ul>
  </section>
  <section id="action-panel" class="action-panel island" aria-label="Действия персонажа" hidden></section>
  <dialog id="character-dialog" class="character-dialog island" aria-labelledby="character-title"></dialog>
  <dialog id="inspiration-dialog" class="character-dialog island" aria-labelledby="inspiration-title"></dialog>
  <section id="dice-tray" class="dice-tray" aria-label="Бросок кубиков" hidden>
    <strong></strong><div></div><p role="status"></p>
  </section>`;

const signed = (value: number) => value >= 0 ? `+${value}` : String(value);

function statusLabels(actor: Actor) {
  return (Object.keys(conditionLabels) as Condition[]).flatMap(condition => {
    const effect = actor.conditions[condition];
    return effect ? [`<span class="condition-status">${conditionLabels[condition]}${effect.remaining ? ` · ${effect.remaining} х.` : ''}</span>`] : [];
  }).join('');
}

export function actorActions(name: string, actor: Actor, participating: boolean, active: boolean, ready: boolean,
  movement: number, pickedAction: string, floorTravel?: { to: Floor; enabled: boolean }) {
  const action = ready && (!participating || actor.action);
  const resource = participating ? `Действие ${Number(actor.action)} · Бонусное ${Number(actor.bonus)}` : 'Свободный режим';
  return `
    <div class="actor-resources">
      <strong>${name}</strong><span>ОЗ <b>${actor.hp}/${actor.maxHp}</b></span><span>КД <b>${armorClass(actor)}</b></span>
      <span>Движение <b>${movement} фт</b></span><span>${participating && !active ? 'Ожидает хода' : resource}</span>
      ${actor.faith ? `<span class="faith-status">Щит веры · ${actor.faith.remaining} х.</span>` : ''}
      ${actor.inspiration ? '<span class="inspiration-status">Вдохновение</span>' : ''}
      ${statusLabels(actor)}
    </div>
    <div class="actor-actions">
      <button class="tool" data-action="move" ${ready && movement > 0 ? '' : 'disabled'} aria-pressed="${pickedAction === 'move'}">Перемещение</button>
      ${floorTravel ? `<button class="tool" data-action="stairs" ${floorTravel.enabled ? '' : 'disabled'}
        title="Поставьте фигурку на площадку лестницы. Нужно ${floorStairCost} фт движения и свободный выход.">${floorTravel.to === 2 ? 'На 2-й этаж' : 'На 1-й этаж'} · ${floorStairCost} фт</button>` : ''}
      <button class="tool" data-action="climb" ${ready && movement > 0 && !actor.conditions.prone ? '' : 'disabled'} aria-pressed="${pickedAction === 'climb'}">Карабкаться</button>
      <button class="tool" data-action="jump" ${ready && movement > 0 && !actor.conditions.prone ? '' : 'disabled'} aria-pressed="${pickedAction === 'jump'}">Прыжок</button>
      <button class="tool" data-action="attack" ${action ? '' : 'disabled'} aria-pressed="${pickedAction === 'attack'}">Атака</button>
      <button class="tool" data-action="shove" ${action ? '' : 'disabled'} aria-pressed="${pickedAction === 'shove'}">Сбить с ног</button>
      ${actor.conditions.prone ? `<button class="tool" data-action="stand" ${ready && movement >= Math.floor(actor.turnSpeed / 2) ? '' : 'disabled'}>Встать</button>` : ''}
      <button class="tool" data-action="dash" ${action && participating ? '' : 'disabled'}>Рывок</button>
      <button class="tool" data-action="dodge" ${action && participating ? '' : 'disabled'}>Уклонение</button>
      <button class="tool" data-action="observe" ${action ? '' : 'disabled'}>Осмотреться</button>
      ${actor.recovery ? `<button class="tool" data-action="recovery" ${ready && actor.bonus && actor.hp < actor.maxHp ? '' : 'disabled'}>Второе дыхание</button>` : ''}
      ${actor.book.length ? `<button class="tool" data-action="book" aria-pressed="${pickedAction === 'cast'}">Заклинания</button>` : ''}
    </div>`;
}

export function spellBookDetails(title: string, actor: Actor, mayAct: boolean, mayBonus = false) {
  const spellBook = actor.book.map(id => {
    const spell: Spell = spells[id];
    const level = spell.level;
    const available = level === 0 || actor.slots[level] > 0;
    return `<button type="button" class="detail-item" data-spell="${id}" ${(spell.effect === 'faith' ? mayBonus : mayAct) && available ? '' : 'disabled'}>
      <strong>${spell.name}</strong>
      <span>${level ? `${level} ур. · ячеек ${actor.slots[level]}` : 'Заговор'} · ${spell.range} фт
        ${spell.damage && !spell.height ? `· ${spell.damage.count}d${spell.damage.die}` : ''} · ${spell.type}${spell.radius ? ` · радиус ${spell.radius} фт` : ''}
        ${spell.effect === 'faith' ? ' · бонусное действие · 100 ходов' : ''}</span>
    </button>`;
  }).join('');
  return `<header class="combat-heading"><div><h2 id="character-title">Книга заклинаний</h2><p>${title}</p></div>
    <form method="dialog"><button class="tool" aria-label="Закрыть" value="close">×</button></form></header>
    <div class="character-details"><p>Сложность спасброска ${spellDifficulty(actor)}</p>${spellBook}</div>`;
}

const abilities = [
  ['СИЛ', 'Сила', 'str'], ['ЛОВ', 'Ловкость', 'dex'], ['ТЕЛ', 'Телосложение', 'con'],
  ['ИНТ', 'Интеллект', 'int'], ['МДР', 'Мудрость', 'wis'], ['ХАР', 'Харизма', 'cha'],
] as const;

const slotIcons = {
  weapon: '<path d="M5 19l9-9m-3 0 3 3m-7 1 3 3m4-7 2-6 4-1-1 4-6 2"/>',
  armor: '<path d="m8 4 4 2 4-2 4 4-3 3v8H7v-8L4 8l4-4Z"/>',
  shield: '<path d="m12 3 7 3v5c0 4-3 7.6-7 10-4-2.4-7-6-7-10V6l7-3Z"/>',
};

function slotIcon(slot: keyof typeof slotIcons) {
  return `<span class="equipment-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${slotIcons[slot]}</svg></span>`;
}

export function characterInspection(actor: Actor, mayEquip: boolean) {
  const weapon = weapons[actor.weapon];
  return `
    <div class="character-health">
      <label for="character-hp">Очки здоровья <b>${actor.hp} / ${actor.maxHp}</b></label>
      <progress id="character-hp" value="${actor.hp}" max="${actor.maxHp}"></progress>
    </div>
    <dl class="character-metrics">
      <div><dt>КД</dt><dd>${armorClass(actor)}</dd></div>
      <div><dt>Инициатива</dt><dd>${signed(modifier(actor.scores.dex))}</dd></div>
      <div><dt>Скорость</dt><dd>${actor.speed} фт</dd></div>
    </dl>
    ${actor.faith ? `<p class="faith-status">Щит веры · ещё ${actor.faith.remaining} х. · +2 КД</p>` : ''}
    ${statusLabels(actor)}
    <label class="inspiration-setting"><input type="checkbox" data-inspiration ${actor.inspiration ? 'checked' : ''}
      ${mayEquip ? '' : 'disabled'}> Героическое вдохновение</label>
    <h3>Характеристики</h3>
    <dl class="ability-grid">${abilities.map(([short, name, key]) => {
      const score = actor.scores[key];
      return `<div><dt><abbr title="${name}">${short}</abbr></dt><dd>${score} <small>${signed(modifier(score))}</small></dd></div>`;
    }).join('')}</dl>
    <h3>Снаряжение</h3>
    <div class="equipment-slots">
      <label>${slotIcon('weapon')}<span><small>Оружие</small><select data-equip="weapon" aria-label="Оружие" ${mayEquip ? '' : 'disabled'}>
        ${actor.carried.weapons.map(id => `<option value="${id}" ${actor.weapon === id ? 'selected' : ''}>${weapons[id].name}</option>`).join('')}
      </select></span></label>
      <p class="equipment-note">Атака ${signed(weaponModifier(actor) + proficiency)} · ${weapon.range} фт</p>
      <label>${slotIcon('armor')}<span><small>Доспех</small><select data-equip="armor" aria-label="Доспех" ${mayEquip ? '' : 'disabled'}>
        ${actor.carried.armor.map(id => `<option value="${id}" ${actor.armor === id ? 'selected' : ''}>${armor[id].name}</option>`).join('')}
      </select></span></label>
      <label>${slotIcon('shield')}<span><small>Щит</small><strong>${actor.shield ? 'Надет · +2 КД' : 'Пусто'}</strong></span>
        ${actor.carried.shield ? `<input type="checkbox" data-equip="shield" aria-label="Надеть щит" ${actor.shield ? 'checked' : ''}
          ${!mayEquip || weapon.hands === 2 ? 'disabled' : ''}>` : ''}</label>
    </div>`;
}
