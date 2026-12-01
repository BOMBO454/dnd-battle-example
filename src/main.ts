import './style.css';
import { canPlace, canStand, edgeAt, edgeBetween, footprint, heightAt, hexKey, internalEdges, isPlayable, jumpRange, movementFeet, movementRange,
  nearestHex, neighbor, placementKey } from './board';
import type { Hex, Placement, Route } from './board';
import { floorStairCost, lanternSources, lightAt, scenes, waterPaths } from './layout';
import type { Floor, Piece, SceneId, SceneLayout } from './layout';
import { blocksMovement, blocksSight, models, movementFor } from './models/catalog';
import type { Category, ModelId } from './models/catalog';
import { cameraPresets, normalizeCameraView, Stage } from './stage';
import type { CameraView } from './stage';
import { SceneSound } from './sound';
import { loadAssets } from './models/assets';
import type { CreateAsset } from './models/assets';
import { advanceTurn, applyCondition, areaAt, armorClass, beginTurn, conditionLabels, endTurn, equipWeapon, expireFaith, feetBetween, lineOpen, makeActor, modifier,
  proficiency, receiveDamage, rerollAttack, roll, rollTotal, sortInitiative, spendMovement, spellAttack, spellDifficulty, spells,
  weaponModifier, weapons } from './combat';
import type { Actor, ArmorId, Die, Encounter, Initiative, Roll, Spell, SpellId, WeaponId } from './combat';
import { actorActions, characterInspection, combatPanels, initiativePanel as initiativeMarkup, spellBookDetails } from './combat-ui';
import { DiceTray } from './dice';
import { canControl, floorOf, layoutFor, newParty, newWorld, tableFor } from './party';
import type { Intent, Party } from './party';
import { invitation, PartyLink } from './party-link';
import type { Replica } from './party-storage';
import { mountSession, sessionPanelMarkup } from './session-ui';

const icons = {
  hex: '<path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path d="m4 7.4 8 4.6 8-4.6M12 12v9.2"/>',
  select: '<path d="M5 3.5 18 13l-6.2.6-2.9 5.5L5 3.5Z"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
  rotate: '<path d="M4 10a8 8 0 1 1 1.8 7.1M4 5v5h5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  reset: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  hero: '<path d="m12 3 7 3v5c0 4-2.6 7.4-7 10-4.4-2.6-7-6-7-10V6z"/><path d="M12 8v7m-3.5-3.5h7"/>',
  enemy: '<path d="M5.5 11 4 5l5 3h6l5-3-1.5 6v4l-3.8 4h-5.4l-3.8-4zM9 13h.1m5.8 0h.1m-4.5 3h3"/>',
  wall: '<path d="M3 5h18v14H3zM3 12h18M9 5v7m6 0v7"/>',
  dungeon: '<path d="M3 20V10a9 9 0 0 1 18 0v10H3Zm5-1v-8a4 4 0 0 1 8 0v8M3 13h5m8 0h5M8 3l2 5m6-5-2 5"/>',
  prop: '<path d="M4 6h16v13H4zM8 6v13m8-13v13M8 16l8-7"/>',
  orbit: '<ellipse cx="12" cy="12" rx="9" ry="5.5" transform="rotate(-27 12 12)"/><circle cx="12" cy="12" r="1.5"/>',
  mouse: '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 6v4"/>',
  sound: '<path d="M4 10v4h4l4 4V6l-4 4H4m11-1a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
  mute: '<path d="M4 10v4h4l4 4V6l-4 4H4m11 0 5 5m0-5-5 5"/>',
  nature: '<path d="m12 3 4.5 6H14l4.8 6.5H5.2L10 9H7.5L12 3Zm0 13v5"/>',
  layers: '<path d="m12 3 8 4.5-8 4.5-8-4.5L12 3ZM4 12l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  combat: '<path d="m4 4 4 1 11 11-3 3L5 8 4 4Zm10 11 3-3m-6-2 5-5 4-1-1 4-5 5M7 17l-3 3m2-5 3 3"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
  character: '<circle cx="12" cy="8" r="3.3"/><path d="M5 20v-1a7 7 0 0 1 14 0v1H5Z"/>',
};

function icon(name: keyof typeof icons, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

const categories: Record<Category, { plural: string; singular: string }> = {
  hero: { plural: 'Герои', singular: 'Герой' },
  enemy: { plural: 'Враги', singular: 'Противник' },
  wall: { plural: 'Стены', singular: 'Стена' },
  prop: { plural: 'Предметы', singular: 'Предмет' },
  nature: { plural: 'Природа', singular: 'Природа' },
};

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

element('app').innerHTML = `
  <header class="topbar">
    <div class="scene-switcher island">
      <div class="brand">
        <span class="brand-mark">${icon('hex', 19)}</span>
        <h1>Грань</h1>
      </div>
      <div class="scene-tabs" id="scene-tabs" role="group" aria-label="Сцены">
        <button type="button" class="tool" data-scene="courtyard" aria-label="Каменный двор" aria-pressed="true" disabled>
          ${icon('wall', 15)}<span>Двор</span>
        </button>
        <button type="button" class="tool" data-scene="forest" aria-label="Лесная поляна" aria-pressed="false" disabled>
          ${icon('nature', 16)}<span>Лес</span>
        </button>
        <button type="button" class="tool" data-scene="siege" aria-label="Штурм крепости" aria-pressed="false" disabled>
          ${icon('combat', 15)}<span>Штурм</span>
        </button>
        <button type="button" class="tool" data-scene="dungeon" aria-label="Подземелье" title="Подземелье · стресс-тест" aria-pressed="false" disabled>
          ${icon('dungeon', 15)}<span>Подземелье</span>
        </button>
      </div>
    </div>
    <div class="scene-tools island" role="group" aria-label="Управление сценой">
      <button id="catalog-toggle" type="button" class="tool" aria-label="Каталог" aria-controls="library-panel"
        aria-expanded="false" title="Каталог">${icon('layers')}</button>
      <button id="settings-toggle" type="button" class="tool" aria-label="Настройки" aria-controls="settings-panel"
        aria-expanded="false" title="Настройки">${icon('settings')}</button>
      <button id="session-toggle" type="button" class="tool" aria-controls="session-panel" aria-expanded="false">Сессия</button>
    </div>
    <div class="match-tools island" role="group" aria-label="Панели матча">
      <button id="combat-toggle" type="button" class="tool" aria-label="Бой и инициатива" aria-controls="initiative-panel"
        aria-expanded="false" title="Бой и инициатива">${icon('combat')}</button>
      <button id="inspector-toggle" type="button" class="tool" aria-label="Карточка персонажа" aria-controls="selection-panel"
        aria-expanded="false" title="Карточка персонажа" disabled>${icon('character')}</button>
    </div>
  </header>
  <main class="workspace">
    <section class="viewport" aria-label="Игровое поле">
      <div id="stage"></div>
      <div class="scene-name">
        <h2 id="scene-title">Каменный двор</h2>
        <p>${icon('hex', 13)}<span id="scene-size">61 гекс</span><span id="scene-count"></span></p>
        <div class="floor-switcher island" id="floor-switcher" role="group" aria-label="Этаж карты" hidden>
          <button type="button" class="tool" data-floor="1" aria-pressed="true">1-й этаж</button>
          <button type="button" class="tool" data-floor="2" aria-pressed="false">2-й этаж</button>
        </div>
      </div>
      <div id="scene-error" class="scene-error" role="alert" hidden></div>
      <p class="range-info" id="range-info" hidden></p>
      <div class="viewport-hint mouse-hint">
        <span>${icon('orbit', 16)}<span>ПКМ · Вращение</span></span>
        <span>${icon('move', 15)}<span>СКМ · Панорама</span></span>
        <span>${icon('mouse', 16)}<span>Колесо · Масштаб</span></span>
      </div>
      <div class="viewport-hint touch-hint">
        <span>${icon('orbit', 16)}<span>Один палец · Вращение</span></span>
        <span>${icon('move', 15)}<span>Два пальца · Панорама и масштаб</span></span>
      </div>
    </section>
    <aside class="sidebar island" id="library-panel" aria-label="Объекты сцены" hidden>
      <section class="library">
        <div class="library-heading">
          <h2>Каталог</h2>
          <button type="button" id="catalog-close" class="tool" aria-label="Закрыть каталог" title="Закрыть каталог">
            ${icon('close', 15)}
          </button>
        </div>
        <div class="categories" id="categories" role="group" aria-label="Категории каталога">
          ${Object.entries(categories).map(([category, labels]) => `
            <button type="button" data-category="${category}" aria-pressed="${category === 'hero'}"
              title="${labels.plural}" aria-label="${labels.plural}">${icon(category as Category, 17)}</button>
          `).join('')}
        </div>
        <div id="catalog" class="catalog"></div>
        <div class="terrain-tools" id="terrain-tools">
          <h3>Террейн</h3>
          <div class="terrain-options">
            <button type="button" class="tool" data-terrain="plain" aria-pressed="false">Ровный гекс</button>
            <button type="button" class="tool" data-terrain="rough" aria-pressed="false">Завал</button>
            <button type="button" class="tool" data-terrain="raise" aria-pressed="false">Поднять на 5 фт</button>
            <button type="button" class="tool" data-terrain="lower" aria-pressed="false">Опустить на 5 фт</button>
            <button type="button" class="tool" data-terrain="river" aria-pressed="false">Проложить ручей</button>
          </div>
          <div class="terrain-options" id="river-options" hidden>
            <button type="button" class="tool" id="river-undo">Шаг назад</button>
            <button type="button" class="tool" id="river-apply">Сохранить ручей</button>
            <button type="button" class="tool" id="river-cancel">Отменить ручей</button>
          </div>
        </div>
      </section>
    </aside>
    <aside class="sidebar settings-panel island" id="settings-panel" aria-label="Настройки сцены" hidden>
      <div class="library-heading">
        <h2>Настройки</h2>
        <button type="button" id="settings-close" class="tool" aria-label="Закрыть настройки">${icon('close', 15)}</button>
      </div>
      <section class="camera-controls" id="camera-controls" aria-labelledby="camera-heading">
        <h3 id="camera-heading">Камера</h3>
        <div class="camera-presets" role="group" aria-label="Ракурсы камеры">
          <button type="button" class="tool" data-preset="tabletop" aria-pressed="false">Настольный</button>
          <button type="button" class="tool" data-preset="top" aria-pressed="false">Сверху</button>
          <button type="button" class="tool" data-preset="low" aria-pressed="false">Низкий</button>
          <button type="button" class="tool" data-preset="isometric" aria-pressed="false">Изометрия</button>
          <button type="button" class="tool" data-preset="perspective" aria-pressed="false">Перспектива</button>
        </div>
        <label for="camera-fov">Поле зрения (FOV) <output id="fov-value" for="camera-fov"></output></label>
        <input id="camera-fov" type="range" min="0" max="85" step="1" value="0">
        <label for="camera-elevation">Наклон <output id="elevation-value" for="camera-elevation"></output></label>
        <input id="camera-elevation" type="range" min="20" max="89" step="1">
        <label for="camera-azimuth">Поворот <output id="azimuth-value" for="camera-azimuth"></output></label>
        <input id="camera-azimuth" type="range" min="-180" max="180" step="1">
        <div class="settings-row">
          <button id="camera-reset" type="button" class="tool" aria-label="Сброс камеры" title="Вернуть сохранённый ракурс и масштаб">
            ${icon('reset', 15)}<span>Центрировать</span>
          </button>
          <button id="sound" type="button" class="tool sound" aria-label="Звук" aria-pressed="true" title="Выключить звук">
            ${icon('sound', 16)}
          </button>
        </div>
      </section>
      <section class="ambient-settings" aria-labelledby="ambient-heading">
        <h3 id="ambient-heading">Эмбиент</h3>
        <p>Crusade - Heavy Industry</p>
        <audio id="ambient-audio" preload="none" loop src="${import.meta.env.BASE_URL}audio/crusade-heavy-industry.mp3"></audio>
        <div class="ambient-controls">
          <button type="button" class="tool" id="ambient-toggle" aria-pressed="false">Включить</button>
          <label for="ambient-volume">Громкость <input id="ambient-volume" type="range" min="0" max="100" value="28"></label>
        </div>
        <small>Kevin MacLeod (<a href="https://incompetech.com/" target="_blank" rel="noopener noreferrer">incompetech.com</a>)
          · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></small>
        <p id="ambient-error" role="status" hidden>Не удалось воспроизвести трек.</p>
      </section>
      <section class="visibility-settings">
        <h3>Видимость</h3>
        <div class="visibility-controls">
          <button type="button" class="tool" id="fog-toggle" aria-pressed="false">Туман войны</button>
          <button type="button" class="tool" id="lighting-toggle" aria-pressed="true">Освещение</button>
        </div>
        <label for="fog-view">Показывать обзор</label>
        <select id="fog-view">
          <option value="hero">Команда 1 · союзники</option>
          <option value="enemy">Команда 2 · противники</option>
          <option value="personal">Выбранная фигурка</option>
        </select>
        <label id="fog-observer-label" hidden>Наблюдатель <select id="fog-observer"></select></label>
        <label for="fog-density">Плотность тумана <output id="fog-density-value" for="fog-density"></output></label>
        <input id="fog-density" type="range" min="10" max="100" step="5" value="80">
      </section>
      <details class="editor-settings">
        <summary>Редактирование сцены</summary>
        <div class="editor-tools" role="group" aria-label="Инструменты сцены">
          <button id="select" type="button" class="tool" aria-pressed="true" aria-label="Выбор" title="Выбор (Esc)">${icon('select')}</button>
          <button id="move" type="button" class="tool" aria-pressed="false" aria-label="Перенос" title="Перенести" disabled>${icon('move')}</button>
          <button id="rotate" type="button" class="tool" aria-label="Поворот" title="Повернуть" disabled>${icon('rotate')}</button>
          <button id="remove" type="button" class="tool destructive" aria-label="Удалить" title="Удалить" disabled>${icon('trash')}</button>
        </div>
      </details>
    </aside>
    ${sessionPanelMarkup}
    <aside class="match-panels" aria-label="Матч">
      <section class="selection island" id="selection-panel" aria-label="Выбранный объект" hidden>
        <div id="selection-detail" class="selection-detail"></div>
      </section>
    </aside>
  </main>
  ${initiativeMarkup}
  <footer class="footer">
    <p id="status" role="status" aria-live="polite"></p>
  </footer>
  ${combatPanels}`;

const status = element('status');
const catalog = element('catalog');
const categoryList = element('categories');
const selectTool = element<HTMLButtonElement>('select');
const moveTool = element<HTMLButtonElement>('move');
const rotateTool = element<HTMLButtonElement>('rotate');
const removeTool = element<HTMLButtonElement>('remove');
const cameraReset = element<HTMLButtonElement>('camera-reset');
const selectionDetail = element('selection-detail');
const rangeInfo = element('range-info');
const soundTool = element<HTMLButtonElement>('sound');
const sceneTabs = element('scene-tabs');
const catalogToggle = element<HTMLButtonElement>('catalog-toggle');
const libraryPanel = element('library-panel');
const settingsPanel = element('settings-panel');
const settingsToggle = element<HTMLButtonElement>('settings-toggle');
const inspectorToggle = element<HTMLButtonElement>('inspector-toggle');
const terrainTools = element('terrain-tools');
const floorSwitcher = element('floor-switcher');
const sessionToggle = element('session-toggle');
const sessionPanel = element('session-panel');
const elevationInput = element<HTMLInputElement>('camera-elevation');
const azimuthInput = element<HTMLInputElement>('camera-azimuth');
const fovInput = element<HTMLInputElement>('camera-fov');
const densityInput = element<HTMLInputElement>('fog-density');

type Targeting = { kind: 'attack'; id: string } | { kind: 'shove'; id: string } | { kind: 'cast'; id: string; spell: SpellId };
type Travel = 'walk' | 'climb' | 'jump';
type TerrainTool = 'plain' | 'rough' | 'raise' | 'lower';
type FogView = 'hero' | 'enemy' | 'personal';
type Mode = { kind: 'select' } | { kind: 'add'; model: ModelId } | { kind: 'move' | 'climb' | 'jump'; id: string } |
  { kind: 'terrain'; tool: TerrainTool } | { kind: 'river'; path: Hex[] } | Targeting;
type SceneCombat = { actors: Map<string, Actor>; encounter?: Encounter; fog: boolean; log: string[] };
const idle = 'Щёлкните по объекту, чтобы выбрать его.';
const compactPanels = matchMedia('(max-width: 760px)');
const cameraStorageKey = 'gran.camera.v1';

function readSetting(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeSetting(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Optional browser storage. */ }
}

function setupAmbient() {
  const audio = element<HTMLAudioElement>('ambient-audio');
  const toggle = element<HTMLButtonElement>('ambient-toggle');
  const volume = element<HTMLInputElement>('ambient-volume');
  const error = element('ambient-error');
  const saved = readSetting('gran.ambient-volume');
  if (saved !== null && Number.isFinite(Number(saved))) volume.value = saved;
  audio.volume = volume.valueAsNumber / 100;
  volume.addEventListener('input', () => {
    audio.volume = volume.valueAsNumber / 100;
    writeSetting('gran.ambient-volume', volume.value);
  });
  const sync = () => {
    toggle.textContent = audio.paused ? 'Включить' : 'Пауза';
    toggle.setAttribute('aria-pressed', String(!audio.paused));
  };
  audio.addEventListener('play', sync);
  audio.addEventListener('pause', sync);
  audio.addEventListener('error', () => {
    error.hidden = false;
    sync();
  });
  toggle.addEventListener('click', () => {
    error.hidden = true;
    if (audio.paused) void audio.play().catch(() => { error.hidden = false; sync(); });
    else audio.pause();
  });
}

setupAmbient();

function savedCameraView(): CameraView {
  try {
    const stored = JSON.parse(readSetting(cameraStorageKey) ?? 'null') as CameraView | null;
    if (stored && Number.isFinite(stored.azimuth) && Number.isFinite(stored.elevation)) return normalizeCameraView(stored);
  } catch {
    // The camera is still configurable if the browser blocks storage.
  }
  return cameraPresets.tabletop;
}

function start(createAsset: CreateAsset) {
  const stage = new Stage(element('stage'), createAsset, savedCameraView());
  const sound = new SceneSound();
  const sessionScenes = new Map<SceneId, Map<string, Piece>>();
  const sessionBoards = new Map<SceneId, { 1: SceneLayout; 2?: SceneLayout }>();
  const sessionCombat = new Map<SceneId, SceneCombat>();
  const dice = new DiceTray(element('dice-tray'));
  const initiativePanel = element('initiative-panel');
  const actionPanel = element('action-panel');
  const dialog = element<HTMLDialogElement>('character-dialog');
  const combatToggle = element<HTMLButtonElement>('combat-toggle');
  const logToggle = element<HTMLButtonElement>('combat-log-toggle');
  const logPanel = element('log-panel');
  let lightingEnabled = readSetting('gran.lighting') !== 'off';
  const savedDensity = Number(readSetting('gran.fog-density') ?? 80);
  densityInput.value = String(Number.isFinite(savedDensity) ? savedDensity : 80);
  stage.setFogDensity(densityInput.valueAsNumber / 100);
  stage.setLighting(lightingEnabled);
  let combat: SceneCombat = { actors: new Map(), fog: false, log: [] };
  const fogViewSelect = element<HTMLSelectElement>('fog-view');
  const fogObserver = element<HTMLSelectElement>('fog-observer');
  const riverOptions = element('river-options');
  const riverUndo = element<HTMLButtonElement>('river-undo');
  const riverApply = element<HTMLButtonElement>('river-apply');
  const riverCancel = element<HTMLButtonElement>('river-cancel');
  const storedView = readSetting('gran.fog-view');
  let fogView: FogView = storedView === 'enemy' || storedView === 'personal' ? storedView : 'hero';
  fogViewSelect.value = fogView;
  let concealedIds = new Set<string>();
  let rolling = false;
  let inspectOpen = !compactPanels.matches;
  let sceneId: SceneId | undefined;
  let board = scenes.courtyard;
  let floor: Floor = 1;
  let floorTransition = false;
  let pieces = new Map<string, Piece>();
  const moving = new Map<string, { reserved: Placement[]; destination: Placement }>();
  const dropping = new Set<string>();
  const entries = Object.entries(models) as [ModelId, (typeof models)[ModelId]][];
  const viewport = element('stage');
  let mode: Mode = { kind: 'select' };
  let selectedId: string | undefined;
  let category: Category = 'hero';
  let nextId = 1;
  let lastPointer: PointerEvent | undefined;
  let pressedAt: { id: number; x: number; y: number } | undefined;
  let opening = true;
  let routes: ReturnType<typeof movementRange> = new Map();
  let rangeActive = false;
  let importedParty: Party | undefined;
  let renderStamp = 0;
  let useInspiration = false;
  let linkReady = false;
  let sessionUi: ReturnType<typeof mountSession> | undefined;
  const link = new PartyLink({
    state: replica => renderReplica(replica),
    update: () => {
      sessionUi?.render();
      syncPartyControls();
      if (linkReady !== link.ready) {
        linkReady = link.ready;
        if (shared() && link.party) updateUi();
      }
    },
    error: text => { sessionUi?.report(text); message(text, true); },
  });

  const shared = () => Boolean(link.access);
  const isPlayer = () => shared() && !link.isDm;
  const assigned = () => link.party && link.access && tableFor(link.party.world).owners[link.access.id];
  const authorized = (id: string) => !shared() || Boolean(link.ready && link.access && link.room && link.party &&
    canControl(tableFor(link.party.world), link.access.id, link.room.dm, id));

  function submit(intent: Intent) {
    if (!shared()) return false;
    link.submit(intent);
    return true;
  }

  function captureParty() {
    const world = newWorld(sceneId ?? 'courtyard');
    for (const [id, layout] of sessionBoards) {
      const state = world.tables[id];
      for (const level of [1, 2] as const) {
        const view = layout[level];
        if (view) state.floors[level] = { terrain: [...view.terrain], heights: [...view.heights!], rivers: view.rivers ?? [] };
      }
      state.pieces = [...sessionScenes.get(id)!.values()];
      const saved = sessionCombat.get(id)!;
      state.actors = Object.fromEntries(saved.actors);
      state.encounter = saved.encounter;
      state.fog = saved.fog;
      state.log = saved.log;
      state.lighting = id === sceneId ? lightingEnabled : importedParty?.world.tables[id]?.lighting ?? lightingEnabled;
      state.owners = Object.fromEntries(Object.entries(importedParty?.world.tables[id]?.owners ?? {})
        .filter(([, pieceId]) => state.pieces.some(piece => piece.id === pieceId)));
    }
    const save = newParty(world);
    if (importedParty) {
      save.undo = importedParty.undo;
      save.redo = importedParty.redo;
    }
    return save;
  }

  function renderReplica(replica: Replica) {
    sessionUi?.report('');
    const revision = ++renderStamp;
    const { world } = replica.party;
    const sceneChanged = sceneId !== world.scene;
    const oldBoard = board;
    const oldPiece = replica.effect?.piece ? pieces.get(replica.effect.piece) : undefined;
    const previousFloor = floor;
    const oldPieces = floorPieces();
    for (const id of Object.keys(scenes) as SceneId[]) {
      const table = world.tables[id];
      if (!table) continue;
      sessionBoards.set(id, { 1: layoutFor(id, table, 1), 2: table.floors[2] && layoutFor(id, table, 2) });
      sessionScenes.set(id, new Map(structuredClone(table.pieces).map(piece => [piece.id, piece])));
      sessionCombat.set(id, { actors: new Map(Object.entries(structuredClone(table.actors))),
        encounter: structuredClone(table.encounter), fog: table.fog, log: [...table.log] });
    }
    sceneId = world.scene;
    pieces = sessionScenes.get(sceneId)!;
    combat = sessionCombat.get(sceneId)!;
    const myHero = assigned();
    const ownPiece = myHero ? pieces.get(myHero) : undefined;
    const updated = oldPiece && pieces.get(oldPiece.id);
    const selected = selectedId ? pieces.get(selectedId) : undefined;
    const levels = sessionBoards.get(sceneId)!;
    floor = sceneChanged ? 1 : previousFloor;
    if (updated && selectedId === updated.id) floor = floorOf(updated);
    if (isPlayer() && ownPiece) floor = floorOf(ownPiece);
    if (!levels[floor]) floor = 1;
    board = levels[floor]!;
    if (!selected || floorOf(selected) !== floor || isPlayer() && selected.id !== myHero) selectedId = undefined;
    if (isPlayer() && ownPiece && !selectedId) selectedId = ownPiece.id;
    if (sceneChanged) {
      selectedId = isPlayer() ? myHero : undefined;
      category = 'hero';
      renderCatalog();
    }
    if (sceneChanged || mode.kind !== 'add' && mode.kind !== 'terrain') mode = { kind: 'select' };
    moving.clear();
    dropping.clear();
    opening = false;
    pressedAt = undefined;
    stage.clearPreview();
    lightingEnabled = tableFor(world).lighting;
    syncBoardFeatures();
    element('scene-title').textContent = board.name;
    element('scene-size').textContent = `${board.cells.length} гексов`;
    for (const button of sceneTabs.querySelectorAll<HTMLButtonElement>('[data-scene]')) {
      button.disabled = false;
      button.setAttribute('aria-pressed', String(button.dataset.scene === sceneId));
    }
    const draw = () => {
      if (revision !== renderStamp) return;
      stage.open(board, floorPieces(), () => {
        stage.setLighting(lightingEnabled);
        stage.select(selectedId);
        updateUi();
        const effect = replica.effect;
        if (effect) {
          if (effect.piece && effect.target) {
            stage.lean(effect.piece, effect.target);
            if (effect.ranged) stage.showAttackArc(effect.piece, effect.target, true);
          }
          if (effect.dice?.length) void dice.show(effect.dice, effect.title, effect.text);
          message(effect.text);
        }
      }, false, !sceneChanged && floor === previousFloor);
    };
    if (oldPiece && updated && replica.effect?.path && floor === previousFloor && !sceneChanged && oldBoard.name === board.name) {
      stage.animateMove(oldPiece, replica.effect.path, oldPieces, draw, replica.effect.travel);
    } else draw();
  }

  function syncPartyControls() {
    const player = isPlayer();
    const exp = element('app').dataset;
    exp.partyPlayer = String(player);
    exp.partyWaiting = String(Boolean(shared() && (!link.party || player && !assigned()) || !shared() && invitation()));
    catalogToggle.hidden = player;
    sceneTabs.querySelectorAll<HTMLButtonElement>('[data-scene]').forEach(button => { button.disabled = opening || player; });
    if (player && !libraryPanel.hidden) setLeftPanel('session');
  }

  function syncInspector() {
    const visible = Boolean(selectedId && inspectOpen);
    inspectorToggle.hidden = !selectedId;
    inspectorToggle.disabled = !selectedId;
    inspectorToggle.setAttribute('aria-expanded', String(visible));
    element('selection-panel').hidden = !visible;
  }

  function setInitiative(open: boolean) {
    initiativePanel.hidden = !open;
    combatToggle.setAttribute('aria-expanded', String(open));
    if (open && compactPanels.matches) {
      setLeftPanel();
      inspectOpen = false;
      syncInspector();
    }
  }

  function setLeftPanel(panel?: 'catalog' | 'settings' | 'session') {
    libraryPanel.hidden = panel !== 'catalog';
    settingsPanel.hidden = panel !== 'settings';
    sessionPanel.hidden = panel !== 'session';
    catalogToggle.setAttribute('aria-expanded', String(panel === 'catalog'));
    settingsToggle.setAttribute('aria-expanded', String(panel === 'settings'));
    sessionToggle.setAttribute('aria-expanded', String(panel === 'session'));
    if (panel === 'settings') syncCameraControls();
    if (panel && compactPanels.matches) {
      setInitiative(false);
      inspectOpen = false;
      syncInspector();
    }
  }

  function syncCameraControls() {
    const view = stage.getCameraView();
    elevationInput.value = String(view.elevation);
    azimuthInput.value = String(view.azimuth);
    fovInput.value = String(view.fov ?? 0);
    element<HTMLOutputElement>('fov-value').value = view.fov ? `${view.fov}°` : 'Орто';
    element<HTMLOutputElement>('elevation-value').value = `${view.elevation}°`;
    element<HTMLOutputElement>('azimuth-value').value = `${view.azimuth}°`;
    for (const button of settingsPanel.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      const preset = cameraPresets[button.dataset.preset as keyof typeof cameraPresets];
      button.setAttribute('aria-pressed', String(preset.azimuth === view.azimuth && preset.elevation === view.elevation &&
        (normalizeCameraView(preset).fov ?? 0) === view.fov));
    }
  }

  function saveCameraView(view: CameraView) {
    stage.setCameraView(view);
    syncCameraControls();
    writeSetting(cameraStorageKey, JSON.stringify(normalizeCameraView(view)));
  }

  function openScene(id: SceneId) {
    if (sceneId === id || rolling || floorTransition) return;
    dice.dismiss();
    for (const [pieceId, { destination }] of moving) pieces.get(pieceId)!.placement = destination;
    moving.clear();
    dropping.clear();
    sceneId = id;
    const template = scenes[id];
    const editable = (layout: SceneLayout): SceneLayout =>
      ({ ...layout, terrain: new Set(layout.terrain), heights: new Map(layout.heights), rivers: [], stairs: new Map(),
        light: { background: layout.light?.background ?? 'bright', sources: [] } });
    if (!sessionBoards.has(id)) {
      sessionBoards.set(id, { 1: editable(template), 2: template.upperFloor && editable(template.upperFloor) });
    }
    if (!sessionScenes.has(id)) {
      const startingPieces = [...template.layout(), ...(template.upperFloor?.layout() ?? [])];
      sessionScenes.set(id, new Map(startingPieces.map(piece => [piece.id, piece])));
    }
    floor = 1;
    board = sessionBoards.get(id)![floor];
    pieces = sessionScenes.get(id)!;
    if (!sessionCombat.has(id)) sessionCombat.set(id, { actors: new Map(), fog: false, log: [] });
    combat = sessionCombat.get(id)!;
    if (dialog.open) dialog.close();
    selectedId = undefined;
    mode = { kind: 'select' };
    opening = true;
    lastPointer = undefined;
    pressedAt = undefined;
    category = id === 'forest' ? 'nature' : id === 'siege' || id === 'dungeon' ? 'wall' : 'hero';
    for (const button of sceneTabs.querySelectorAll<HTMLButtonElement>('button')) {
      button.disabled = false;
      button.setAttribute('aria-pressed', String(button.dataset.scene === id));
    }
    element('scene-title').textContent = board.name;
    element('scene-size').textContent = `${board.cells.length} гексов`;
    renderCatalog();
    updateUi();
    clearHover();
    message('Поле собирается…');
    stage.open(board, floorPieces(), () => {
      opening = false;
      updateUi();
      message(idle);
      if (lastPointer) preview(lastPointer);
      else clearHover();
    });
    if (opening) updateFog();
  }

  function floorPieces(level: Floor = floor) {
    return [...pieces.values()].filter(piece => (piece.floor ?? 1) === level);
  }

  function switchFloor(level: Floor, id?: string) {
    const layout = sceneId ? sessionBoards.get(sceneId)?.[level] : undefined;
    if (!layout || opening || rolling || moving.size || dropping.size || floor === level) return;
    floor = level;
    board = layout;
    selectedId = undefined;
    mode = { kind: 'select' };
    lastPointer = undefined;
    pressedAt = undefined;
    if (dialog.open) dialog.close();
    syncBoardFeatures();
    element('scene-size').textContent = `${board.cells.length} гексов`;
    stage.open(board, floorPieces(), () => select(id), false);
    if (!id) message(level === 2 ? 'Верхняя галерея · лестничная площадка отмечена золотым кругом.' :
      'Первый этаж · лестничная площадка отмечена золотым кругом.');
  }

  function landingFor(piece: Piece) {
    if (piece.placement.kind !== 'hex') return;
    const origin = piece.placement.hex;
    const stairs = board.floorStairs?.find(link => hexKey(floor === 1 ? link.lower : link.upper) === hexKey(origin));
    if (stairs) return floor === 1 ? stairs.upper : stairs.lower;
  }

  function otherFloor(): Floor { return floor === 1 ? 2 : 1; }

  function canUseFloorStairs(piece: Piece, landing: Hex) {
    const actor = actorFor(piece.id);
    return actor && !actor.conditions.prone && !moving.size && !dropping.size && availableMovement(piece.id) >= floorStairCost &&
      canStand(footprint(landing, movementFor(piece.model, piece.rotation)), movementBoard(piece.id, otherFloor()));
  }

  function travelFloor(piece: Piece) {
    if (submit({ kind: 'stairs', id: piece.id })) return;
    const landing = landingFor(piece);
    if (!landing || !canUseFloorStairs(piece, landing)) return;
    const level = otherFloor();
    const layout = sessionBoards.get(sceneId!)![level]!;
    const actor = actorFor(piece.id)!;
    if (combat.encounter && !spendMovement(actor, floorStairCost)) return;
    actor.runUp = 0;
    floorTransition = opening = true;
    clearHover();
    updateUi();
    sound.play('move');
    stage.walkFloorStair(piece.id, landing, heightAt(landing, layout.heights), () => {
      piece.placement = { kind: 'hex', hex: landing };
      piece.floor = level;
      floorTransition = opening = false;
      switchFloor(level, piece.id);
      const result = `${models[piece.model].name} · ${level}-й этаж · ${floorStairCost} фт движения`;
      addLog(result);
      renderCombat();
      message(result);
      sound.play('land');
    });
  }

  function message(text: string, isError = false) {
    status.textContent = text;
    status.classList.toggle('is-error', isError);
    if (isError) sound.play('invalid');
  }

  function renderCatalog() {
    for (const tab of categoryList.querySelectorAll<HTMLButtonElement>('button')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.category === category));
    }
    catalog.innerHTML = entries.filter(([, model]) => model.category === category).map(([id, model]) => `
      <button type="button" class="catalog-item" data-model="${id}" aria-label="Добавить: ${model.name}" aria-pressed="false">
        <span class="item-symbol">${icon(model.category, 20)}</span>
        <span>${model.name}</span>
        <span class="add-symbol">${icon('plus', 16)}</span>
      </button>`).join('');
  }

  function actorFor(id: string): Actor | undefined {
    const existing = combat.actors.get(id);
    if (existing) return existing;
    const piece = pieces.get(id);
    if (!piece) return;
    const actor = makeActor(piece.model);
    if (actor) combat.actors.set(id, actor);
    return actor;
  }

  function canAct(id: string) {
    const actor = actorFor(id);
    return Boolean(authorized(id) && actor && actor.hp > 0 && !actor.conditions.asleep && !isBusy(id) && !opening && !rolling &&
      (!combat.encounter || combat.encounter.active === id));
  }

  function availableMovement(id: string) {
    const actor = actorFor(id);
    return actor && canAct(id) ? (combat.encounter ? actor.movement : actor.speed) : 0;
  }

  function canUseAction(id: string) {
    return canAct(id) && (!combat.encounter || Boolean(actorFor(id)?.action));
  }

  function canUseBonus(id: string) {
    return canAct(id) && (!combat.encounter || Boolean(actorFor(id)?.bonus));
  }

  function seesInLight(actor: Actor, target: Hex, distance: number) {
    return !lightingEnabled || lightAt(board, target) !== 'dark' || actor.darkvision >= distance;
  }

  function fearSource(actor: Actor) {
    const id = actor.conditions.frightened?.source;
    const piece = id ? pieces.get(id) : undefined;
    return piece && (piece.floor ?? 1) === floor && (actorFor(piece.id)?.hp ?? 0) > 0 ? piece : undefined;
  }

  function seesPiece(from: Hex, actor: Actor, piece: Piece, walls: ReadonlySet<string>) {
    return occupiedCells(piece).some(to => seesInLight(actor, to, feetBetween(from, to)) &&
      lineOpen(from, to, walls, board.heights));
  }

  function travelMode(): Travel {
    return mode.kind === 'climb' || mode.kind === 'jump' ? mode.kind : 'walk';
  }

  function startTurn(id: string) {
    expireFaith(combat.actors.values(), id, true);
    beginTurn(actorFor(id)!);
  }

  function friendly(piece: Piece): boolean {
    return models[piece.model].category === 'hero';
  }

  function occupiedCells(piece: Piece): Hex[] {
    return piece.placement.kind === 'hex' ? footprint(piece.placement.hex, movementFor(piece.model, piece.rotation)) : [];
  }

  function sightWalls(): Set<string> {
    const walls = new Set<string>();
    for (const piece of floorPieces()) {
      if (piece.placement.kind === 'edge' && blocksSight(piece.model)) walls.add(placementKey(piece.placement));
    }
    return walls;
  }

  function syncBoardFeatures() {
    board.stairs!.clear();
    const active = floorPieces();
    for (const piece of active) {
      if (piece.model === 'stairs' && piece.placement.kind === 'edge') {
        board.stairs!.set(placementKey(piece.placement), piece.placement.edge);
      }
    }
    board.light!.sources = lanternSources(active);
  }

  function updateFog() {
    concealedIds = new Set();
    if (!combat.fog && !isPlayer()) {
      stage.setFog([], concealedIds);
      return;
    }
    const walls = sightWalls();
    const isViewer = (piece: Piece) => isPlayer() ? piece.id === assigned() :
      fogView === 'personal' ? piece.id === selectedId : friendly(piece) === (fogView === 'hero');
    const active = floorPieces();
    const scouts = active.flatMap(piece => {
      if (!isViewer(piece)) return [];
      const actor = actorFor(piece.id);
      if (!actor || actor.hp <= 0 || actor.conditions.asleep) return [];
      return occupiedCells(piece).map(hex => ({ hex, actor }));
    });
    const hidden = board.cells.filter(cell => !scouts.some(({ hex, actor }) => {
      const distance = feetBetween(hex, cell);
      return (distance === 0 || (distance <= Math.max(30, actor.darkvision) && seesInLight(actor, cell, distance))) &&
        lineOpen(hex, cell, walls, board.heights);
    }));
    const hiddenKeys = new Set(hidden.map(hexKey));
    for (const piece of active) {
      if (isMiniature(piece.model) && !isViewer(piece) &&
          occupiedCells(piece).every(cell => hiddenKeys.has(hexKey(cell)))) concealedIds.add(piece.id);
    }
    stage.setFog(hidden, concealedIds);
  }

  function renderCombat() {
    const encounter = combat.encounter;
    const actor = selectedId ? actorFor(selectedId) : undefined;
    const piece = selectedId ? pieces.get(selectedId) : undefined;
    actionPanel.hidden = !actor || !piece;
    if (actor && piece) {
      const landing = landingFor(piece);
      actionPanel.innerHTML = actorActions(models[piece.model].name, actor, Boolean(encounter),
        encounter?.active === piece.id, canAct(piece.id),
        availableMovement(piece.id), mode.kind, board.floorStairs?.length ?
          { to: otherFloor(), enabled: Boolean(landing && canUseFloorStairs(piece, landing)) } : undefined);
      if (shared() && actor.inspiration) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = 'party-inspiration';
        input.checked = useInspiration;
        label.append(input, ' Вдохновение для следующей атаки');
        label.className = 'party-inspiration';
        actionPanel.querySelector('.actor-resources')?.append(label);
      }
    }
    element('round-label').textContent = encounter ? `Раунд ${encounter.round}` : '';
    const activePiece = encounter?.active ? pieces.get(encounter.active) : undefined;
    initiativePanel.dataset.team = activePiece ? (friendly(activePiece) ? 'hero' : 'enemy') : '';
    const disabled = opening || rolling || moving.size > 0 || Boolean(board.floorStairs?.length && dropping.size) ||
      shared() && !link.ready;
    const mayEnd = !isPlayer() || Boolean(encounter?.active && encounter.active === assigned());
    element('initiative-buttons').innerHTML = encounter ?
      `<button class="tool" data-turn="next" ${disabled || !encounter.active || !mayEnd ? 'disabled' : ''}>Следующий ход</button>
        ${isPlayer() ? '' : `<button class="tool" data-turn="stop" ${disabled ? 'disabled' : ''}>Завершить</button>`}` :
      isPlayer() ? '' : `<button class="tool" data-turn="start" ${disabled ? 'disabled' : ''}>Бросить инициативу</button>
        <button class="tool" data-turn="rest" ${disabled ? 'disabled' : ''}>Отдых</button>`;
    element('initiative-order').innerHTML = (encounter?.order ?? []).flatMap(({ id, score }) => {
      const piece = pieces.get(id);
      const member = actorFor(id);
      if (!piece || !member) return [];
      return `<li><button type="button" data-participant="${id}" data-team="${friendly(piece) ? 'hero' : 'enemy'}" aria-current="${encounter?.active === id ? 'step' : 'false'}"
        ${disabled || (fogView !== 'personal' && concealedIds.has(id)) ? 'disabled' : ''}><b>${score}</b>
        <span>${fogView !== 'personal' && concealedIds.has(id) ? 'Фигурка вне обзора' : models[piece.model].name}</span>
        <small>${fogView !== 'personal' && concealedIds.has(id) ? '' :
          `${member.hp}/${member.maxHp} ОЗ${board.floorStairs?.length ? ` · ${piece.floor ?? 1}-й этаж` : ''}`}</small></button></li>`;
    }).join('');
    element('combat-log').replaceChildren(...(combat.log.length ? combat.log.slice().reverse() : ['Действий пока нет.']).map(line => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }));
    const fog = element<HTMLButtonElement>('fog-toggle');
    fog.disabled = opening || rolling;
    fog.setAttribute('aria-pressed', String(combat.fog));
    fogViewSelect.disabled = opening || rolling || !combat.fog;
    element('fog-observer-label').hidden = !combat.fog || fogView !== 'personal';
    if (combat.fog && fogView === 'personal') {
      fogObserver.innerHTML = '<option value="">Выберите фигурку</option>' +
        [...pieces.values()].filter(piece => isMiniature(piece.model)).map(piece =>
          `<option value="${piece.id}">${models[piece.model].name} · ${occupiedCells(piece).map(hexKey).join(' / ')}</option>`).join('');
      fogObserver.value = selectedId ?? '';
      if (!fogObserver.value) fogObserver.selectedIndex = 0;
      fogObserver.disabled = opening || rolling;
    }
    element('lighting-toggle').setAttribute('aria-pressed', String(lightingEnabled));
    element<HTMLOutputElement>('fog-density-value').value = `${densityInput.value}%`;
    element<HTMLButtonElement>('manual-roll').disabled = opening || rolling;
    if (dialog.open && actor && piece) {
      dialog.innerHTML = spellBookDetails(models[piece.model].name, actor, canUseAction(piece.id), canUseBonus(piece.id));
    }
  }

  function updateUi() {
    syncBoardFeatures();
    if (!opening) stage.setLanterns(board.light!.sources);
    updateFog();
    if (selectedId && (isPlayer() && selectedId !== assigned() || fogView !== 'personal' && concealedIds.has(selectedId))) {
      selectedId = undefined;
      mode = { kind: 'select' };
      stage.select();
      clearHover();
    }
    const piece = selectedId ? pieces.get(selectedId) : undefined;
    floorSwitcher.hidden = !board.floorStairs?.length;
    for (const button of floorSwitcher.querySelectorAll<HTMLButtonElement>('[data-floor]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.floor) === floor));
      button.disabled = opening || rolling || moving.size > 0 || dropping.size > 0;
    }
    syncInspector();
    const busy = piece ? isBusy(piece.id) : false;
    selectTool.disabled = opening || rolling;
    selectTool.setAttribute('aria-pressed', String(mode.kind === 'select'));
    moveTool.setAttribute('aria-pressed', String(mode.kind === 'move'));
    rotateTool.disabled = removeTool.disabled = !piece || busy || rolling;
    moveTool.disabled = !piece || busy || rolling || (isMiniature(piece.model) && availableMovement(piece.id) <= 0);
    for (const button of catalog.querySelectorAll<HTMLButtonElement>('button')) {
      button.disabled = opening || rolling;
      button.setAttribute('aria-pressed', String(mode.kind === 'add' && button.dataset.model === mode.model));
    }
    for (const button of terrainTools.querySelectorAll<HTMLButtonElement>('button[data-terrain]')) {
      button.disabled = opening || rolling || moving.size > 0;
      button.setAttribute('aria-pressed', String(mode.kind === 'river' ? button.dataset.terrain === 'river' :
        mode.kind === 'terrain' && mode.tool === button.dataset.terrain));
    }
    const riverSteps = mode.kind === 'river' ? mode.path.length : 0;
    riverOptions.hidden = mode.kind !== 'river';
    riverUndo.disabled = rolling || riverSteps === 0;
    riverApply.disabled = rolling || riverSteps < 2;
    riverCancel.disabled = rolling;
    if (piece) {
      const { name, category } = models[piece.model];
      const location = piece.placement.kind === 'hex'
        ? `Гекс ${piece.placement.hex.q}, ${piece.placement.hex.r}${board.heights ? ` · ${heightAt(piece.placement.hex, board.heights)} фт` : ''}`
        : `Ребро ${piece.placement.edge.side + 1} · Гекс ${piece.placement.edge.hex.q}, ${piece.placement.edge.hex.r}`;
      const trait = piece.model === 'colossus' ? ' · 3 гекса' : piece.model === 'winged' ? ' · Полёт' : '';
      const actor = actorFor(piece.id);
      const light = lightingEnabled && board.light && piece.placement.kind === 'hex' ?
        ({ bright: 'Яркий свет', dim: 'Полумрак', dark: 'Темнота' } as const)[lightAt(board, piece.placement.hex)] : '';
      const focusedSlot = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.equip : undefined;
      selectionDetail.innerHTML = `<div class="selected-item">
        <span class="item-symbol">${icon(category, 21)}</span>
        <div><h2>${name}</h2><p>${categories[category].singular}${trait} · ${busy ? 'В движении' : location}</p>${light ? `<p>${light}</p>` : ''}</div>
      </div>${actor ? characterInspection(actor, authorized(piece.id) && !combat.encounter && !busy && !rolling) : ''}`;
      if (focusedSlot) selectionDetail.querySelector<HTMLElement>(`[data-equip="${focusedSlot}"]`)?.focus({ preventScroll: true });
    } else {
      selectionDetail.textContent = 'Объект не выбран';
    }
    element('scene-count').textContent = `Объектов: ${floorPieces().length}`;
    element('app').dataset.lighting = lightingEnabled ? board.light?.background ?? 'bright' : 'bright';
    stage.setFaith([...combat.actors].filter(([, actor]) => actor.faith).map(([id]) => id));
    const budget = piece ? availableMovement(piece.id) : 0;
    stage.setFallen(new Set([...combat.actors].filter(([, actor]) => actor.conditions.prone).map(([id]) => id)));
    stage.setOwner(isPlayer() && floorPieces().some(candidate => candidate.id === assigned()) ? assigned() : undefined);
    const activeHex = piece && budget > 0 && mode.kind !== 'attack' && mode.kind !== 'shove' && mode.kind !== 'cast' && piece.placement.kind === 'hex' ?
      piece.placement.hex : undefined;
    rangeActive = Boolean(activeHex);
    routes = new Map();
    if (activeHex && piece) {
      const movement = { ...movementFor(piece.model, piece.rotation) };
      if (mode.kind === 'climb') movement.flight = false;
      const walkable = movementBoard(piece.id);
      const actor = actorFor(piece.id)!;
      if (actor.conditions.prone) movement.flight = false;
      if (mode.kind === 'jump') {
        const run = actor.runUp >= 10;
        routes = jumpRange(activeHex, walkable, movement, budget, Math.floor(actor.scores.str / (run ? 1 : 2)),
          Math.max(0, Math.floor((3 + modifier(actor.scores.str)) / (run ? 1 : 2))));
      } else {
        routes = movementRange(activeHex, walkable, movement, board.terrain, budget, mode.kind === 'climb', Boolean(actor.conditions.prone));
      }
    }
    const anchors = [...routes.values()].map(({ path }) => path[path.length - 1]);
    if (activeHex) anchors.push(activeHex);
    stage.showRange(anchors);
    showDistance();
    renderCombat();
    syncPartyControls();
    sessionUi?.render();
  }

  function showDistance(route?: Route, invalid = false) {
    rangeInfo.hidden = !rangeActive;
    if (!rangeActive) return;
    const budget = selectedId ? availableMovement(selectedId) : movementFeet;
    const label = invalid ? 'Гекс недоступен' : route ? `${route.cost} из ${budget} футов` :
      routes.size ? `Дальность хода · ${budget} футов` : 'Нет доступных гексов';
    if (rangeInfo.textContent !== label) rangeInfo.textContent = label;
    rangeInfo.classList.toggle('is-error', invalid);
  }

  function isBusy(id: string) {
    return moving.has(id) || dropping.has(id);
  }

  function clearHover(cursor?: string) {
    const waiting = opening || rolling || (selectedId !== undefined && isBusy(selectedId));
    viewport.dataset.cursor = cursor ?? (waiting ? 'wait' :
      mode.kind === 'add' || mode.kind === 'terrain' || mode.kind === 'river' ? 'add' : 'default');
    stage.clearPreview();
    showDistance();
  }

  function select(id?: string) {
    if (isPlayer() && id && id !== assigned()) return;
    const pieceFloor = id ? pieces.get(id)?.floor ?? 1 : floor;
    if (pieceFloor !== floor) {
      switchFloor(pieceFloor, id);
      return;
    }
    if (mode.kind === 'river') stage.refreshRivers();
    if (id && fogView !== 'personal' && concealedIds.has(id)) id = undefined;
    if (id !== selectedId && !compactPanels.matches) inspectOpen = true;
    selectedId = id;
    mode = { kind: 'select' };
    clearHover();
    stage.select(id);
    updateUi();
    const piece = id ? pieces.get(id) : undefined;
    message(piece ? (isBusy(piece.id) ? 'Объект в движении.' :
      isMiniature(piece.model) ? (availableMovement(piece.id) ? 'Выберите подсвеченный гекс для перемещения.' :
        'Характеристики и ресурсы фигурки отображаются внизу.') :
      'Используйте панель инструментов, чтобы изменить объект.') : idle);
  }

  function isMiniature(model: ModelId) {
    return models[model].category === 'hero' || models[model].category === 'enemy';
  }

  function destination(point: { x: number; z: number }, model: ModelId): Placement | undefined {
    if (models[model].category === 'wall') {
      const edge = edgeAt(point, board.radius);
      return edge ? { kind: 'edge', edge } : undefined;
    }
    const hex = nearestHex(point);
    return isPlayable(hex, board.radius, board.playable) ? { kind: 'hex', hex } : undefined;
  }

  function piecePlacements(piece: Piece): Placement[] {
    if (piece.placement.kind === 'edge') return [piece.placement];
    return footprint(piece.placement.hex, movementFor(piece.model, piece.rotation)).map(hex => ({ kind: 'hex', hex }));
  }

  function movementBoard(ignore?: string, level: Floor = floor) {
    const layout = level === floor ? board : sessionBoards.get(sceneId!)![level]!;
    const occupied = new Set<string>();
    const walls = new Set<string>();
    for (const piece of floorPieces(level)) {
      if (piece.id === ignore) continue;
      for (const placement of piecePlacements(piece)) {
        if (placement.kind === 'hex') occupied.add(hexKey(placement.hex));
        else if (blocksMovement(piece.model)) walls.add(placementKey(placement));
      }
    }
    for (const [id, { reserved }] of moving) {
      if ((pieces.get(id)?.floor ?? 1) !== level) continue;
      for (const placement of reserved) {
        if (placement.kind === 'hex') occupied.add(hexKey(placement.hex));
      }
    }
    const actor = ignore ? actorFor(ignore) : undefined;
    const source = actor && level === floor ? fearSource(actor) : undefined;
    const sight = source ? sightWalls() : undefined;
    const distance = (hex: Hex) => Math.min(...occupiedCells(source!).map(cell => feetBetween(hex, cell)));
    const allowStep = actor && source && sight ? (from: Hex, to: Hex) =>
      distance(to) >= distance(from) || !seesPiece(from, actor, source, sight) : undefined;
    return { occupied, walls, radius: layout.radius, heights: layout.heights, stairs: layout.stairs, playable: layout.playable, allowStep };
  }

  function available(placement: Placement, model: ModelId, rotation: number, ignore?: string) {
    if (placement.kind === 'hex') {
      return canStand(footprint(placement.hex, movementFor(model, rotation)), movementBoard(ignore));
    }
    const occupied = floorPieces().filter(piece => piece.id !== ignore);
    const { hex } = placement.edge;
    const next = neighbor(placement.edge);
    const fromExists = isPlayable(hex, board.radius, board.playable);
    const toExists = isPlayable(next, board.radius, board.playable);
    if (!fromExists && !toExists) return false;
    if (!canPlace(placement, occupied.map(piece => piece.placement), board.radius)) return false;
    if (model === 'stairs') {
      return fromExists && toExists &&
        Math.abs(heightAt(hex, board.heights) - heightAt(next, board.heights)) === 5;
    }
    if (!blocksMovement(model)) return true;
    const key = placementKey(placement);
    const reserved = [...moving.values()].flatMap(move => move.reserved);
    if (reserved.some(other => placementKey(other) === key)) return false;
    return !occupied.some(piece => piece.model === 'colossus' && piece.placement.kind === 'hex' &&
      internalEdges(footprint(piece.placement.hex, movementFor(piece.model, piece.rotation)))
        .some(edge => placementKey({ kind: 'edge', edge }) === key));
  }

  function explicitPlacement(): { model: ModelId; rotation: number; id?: string } | undefined {
    if (mode.kind === 'add') return { model: mode.model, rotation: 0 };
    if (mode.kind === 'move' || mode.kind === 'climb' || mode.kind === 'jump') return pieces.get(mode.id);
  }

  function addLog(line: string) {
    combat.log.push(line);
    if (combat.log.length > 40) combat.log.shift();
  }

  async function showRoll(rolls: Roll[], title: string, result: string) {
    rolling = true;
    updateUi();
    try {
      sound.play('move');
      await dice.show(rolls, title, result);
      sound.play('land');
    } finally {
      rolling = false;
      updateUi();
    }
  }

  async function offerInspiration(actor: Actor, rolls: Roll[], title: string) {
    if (!actor.inspiration) return;
    const choice = element<HTMLDialogElement>('inspiration-dialog');
    rolling = true;
    updateUi();
    try {
      await dice.show(rolls, title, 'Бросок атаки');
      choice.returnValue = '';
      choice.innerHTML = `<header class="combat-heading"><h2 id="inspiration-title">Бросок атаки</h2></header>
        <form class="reroll-options" method="dialog">
          <button type="submit" class="tool" value="keep" autofocus>Оставить бросок</button>
          ${rolls.map(({ value }, index) => `<button type="submit" class="tool" value="${index}">Перебросить d20 (${value}) за вдохновение</button>`).join('')}
        </form>`;
      await new Promise<void>(resolve => {
        choice.addEventListener('close', () => resolve(), { once: true });
        choice.showModal();
      });
      if (choice.returnValue === '' || choice.returnValue === 'keep') return;
      const index = Number(choice.returnValue);
      const before = rolls[index].value;
      if (rerollAttack(actor, rolls, index)) addLog(`Героическое вдохновение · d20 ${before} → ${rolls[index].value}.`);
    } finally {
      rolling = false;
    }
  }

  function targetPlan(command: Targeting, point: { x: number; z: number } | null, hitId?: string) {
    const caster = pieces.get(command.id);
    const actor = actorFor(command.id);
    const spell: Spell | undefined = command.kind === 'cast' ? spells[command.spell] : undefined;
    const allowed = spell?.effect === 'faith' ? canUseBonus(command.id) : canUseAction(command.id);
    if (!caster || !actor || !allowed) return;
    const hit = hitId ? pieces.get(hitId) : undefined;
    const hex = !spell?.radius && hit?.placement.kind === 'hex' ? hit.placement.hex : point ? nearestHex(point) : undefined;
    if (!hex) return;
    if (!isPlayable(hex, board.radius, board.playable)) return;
    const walls = sightWalls();
    const origins = occupiedCells(caster);
    const range = command.kind === 'shove' ? 5 : spell?.range ?? weapons[actor.weapon].range;
    const reachable = (cell: Hex) => origins.some(origin =>
      Math.hypot(feetBetween(origin, cell), heightAt(origin, board.heights) - heightAt(cell, board.heights)) <= range &&
      lineOpen(origin, cell, walls, board.heights));
    if (spell?.radius) {
      if (!reachable(hex)) return;
      const area = areaAt(hex, spell.radius, board.cells, walls, board.heights, spell.height);
      const keys = new Set(area.map(hexKey));
      const targets = floorPieces().filter(piece => !isBusy(piece.id) && (actorFor(piece.id)?.hp ?? 0) > 0 &&
        occupiedCells(piece).some(cell => keys.has(hexKey(cell))));
      return { area, targets };
    }
    const target = hitId ? pieces.get(hitId) : floorPieces().find(piece =>
      actorFor(piece.id) && occupiedCells(piece).some(cell => hexKey(cell) === hexKey(hex)));
    if (!target || (target.id === caster.id && spell?.effect !== 'faith') || isBusy(target.id) || (actorFor(target.id)?.hp ?? 0) <= 0) return;
    const area = occupiedCells(target);
    if (combat.fog && concealedIds.has(target.id)) return;
    if (!area.some(reachable)) return;
    return { area, targets: [target] };
  }

  async function resolveTarget(command: Targeting, targets: Piece[]) {
    const source = actorFor(command.id)!;
    const attacker = pieces.get(command.id)!;
    const spell: Spell | undefined = command.kind === 'cast' ? spells[command.spell] : undefined;
    const weapon = weapons[source.weapon];
    const faith = spell?.effect === 'faith';
    const allowed = faith ? canUseBonus(command.id) : canUseAction(command.id);
    if (!allowed || (spell && spell.level !== 0 && !source.slots[spell.level])) return;
    if (combat.encounter) {
      if (faith) source.bonus = false;
      else source.action = false;
    }
    if (spell && spell.level !== 0) source.slots[spell.level]--;
    stage.clearPreview();
    mode = { kind: 'select' };
    if (faith) {
      const piece = targets[0];
      expireFaith(combat.actors.values(), command.id);
      actorFor(piece.id)!.faith = { caster: command.id, remaining: 100 };
      stage.lean(command.id, piece.id);
      const result = `Щит веры · ${models[piece.model].name} · +2 КД на 100 ходов.`;
      addLog(result);
      message(result);
      updateUi();
      return;
    }
    if (targets[0]) {
      stage.lean(command.id, targets[0].id);
      if (spell ? spell.radius === 0 && spell.range > 5 : command.kind === 'attack' && weapon.range > 5) {
        stage.showAttackArc(command.id, targets[0].id, true);
      }
    }
    const diceResults: Roll[] = [];
    const damage: { id: string; target: Actor; points: number; label: string }[] = [];
    let result: string;
    const title = command.kind === 'shove' ? 'Сбить с ног' : spell?.name ?? weapon.name;
    if (command.kind === 'shove' || spell?.effect === 'frightened' || spell?.effect === 'asleep') {
      const condition = command.kind === 'shove' ? 'prone' : spell?.effect as 'frightened' | 'asleep';
      const dc = command.kind === 'shove' ? 8 + proficiency + modifier(source.scores.str) : spellDifficulty(source);
      const labels = targets.map(piece => {
        const target = actorFor(piece.id)!;
        const save = roll(20)[0];
        diceResults.push(save);
        const bonus = condition === 'prone' ? modifier(Math.max(target.scores.str, target.scores.dex)) : modifier(target.scores.wis);
        const passes = !(condition === 'prone' && target.conditions.asleep) && save.value + bonus >= dc;
        if (!passes) {
          applyCondition(target, condition, command.id);
          if (condition === 'asleep') expireFaith(combat.actors.values(), piece.id);
        }
        return `${models[piece.model].name} · ${passes ? 'сопротивляется' : conditionLabels[condition]}`;
      });
      result = `СЛ ${dc} · ${labels.join(', ') || 'целей в области нет'}`;
    } else if (spell?.save && spell.damage) {
      const damageRoll = roll(spell.damage.die, spell.damage.count);
      diceResults.push(...damageRoll);
      const total = rollTotal(damageRoll);
      const dc = spellDifficulty(source);
      for (const piece of targets) {
        const target = actorFor(piece.id)!;
        const saveRoll = roll(20, spell.save === 'dex' && target.dodging ? 2 : 1);
        diceResults.push(...saveRoll);
        const savingThrow = Math.max(...saveRoll.map(item => item.value)) + modifier(target.scores[spell.save]);
        const points = savingThrow >= dc && !(spell.save === 'dex' && target.conditions.asleep) ? Math.floor(total / 2) : total;
        damage.push({ id: piece.id, target, points, label: `${models[piece.model].name} −${points} ОЗ (спасбросок ${savingThrow})` });
      }
      result = `${total} урона · СЛ ${dc} · ${targets.length ? damage.map(hit => hit.label).join(', ') : 'целей в области нет'}`;
    } else {
      const piece = targets[0];
      const target = actorFor(piece.id)!;
      const walls = sightWalls();
      const nearEnemy = (spell?.range ?? weapon.range) > 5 && floorPieces().some(other =>
        friendly(attacker) !== friendly(other) && (actorFor(other.id)?.hp ?? 0) > 0 &&
        occupiedCells(attacker).some(a => occupiedCells(other).some(b =>
          feetBetween(a, b) <= 5 && lineOpen(a, b, walls, board.heights))));
      const sees = occupiedCells(attacker).some(a => occupiedCells(piece).some(b =>
        seesInLight(source, b, feetBetween(a, b))));
      const seen = occupiedCells(piece).some(b => occupiedCells(attacker).some(a =>
        seesInLight(target, a, feetBetween(a, b))));
      const close = occupiedCells(attacker).some(a => occupiedCells(piece).some(b =>
        Math.hypot(feetBetween(a, b), heightAt(a, board.heights) - heightAt(b, board.heights)) <= 5));
      const frightening = fearSource(source);
      const afraid = frightening && occupiedCells(attacker).some(a => seesPiece(a, source, frightening, walls));
      const advantage = !seen || Boolean(target.conditions.prone && close) || Boolean(target.conditions.asleep);
      const disadvantage = !sees || (target.dodging && seen && !target.conditions.asleep) || nearEnemy ||
        Boolean(source.conditions.prone || (target.conditions.prone && !close) || afraid);
      const attackRoll = roll(20, advantage !== disadvantage ? 2 : 1);
      await offerInspiration(source, attackRoll, title);
      diceResults.push(...attackRoll);
      const natural = (advantage && !disadvantage ? Math.max : Math.min)(...attackRoll.map(item => item.value));
      const score = natural + (spell ? spellAttack(source) : weaponModifier(source) + proficiency);
      const ac = armorClass(target);
      if (natural !== 1 && (natural === 20 || score >= ac)) {
        const formula = spell?.damage ?? weapon.damage;
        const critical = natural === 20 || Boolean(target.conditions.asleep && close);
        const damageRoll = formula ? roll(formula.die, formula.count * (critical ? 2 : 1)) : [];
        diceResults.push(...damageRoll);
        const points = Math.max(0, rollTotal(damageRoll) + (spell ? 0 : weaponModifier(source)) + (formula ? 0 : 1));
        damage.push({ id: piece.id, target, points, label: models[piece.model].name });
        result = `${critical ? 'Критическое попадание' : 'Попадание'} · ${score} против КД ${ac} · ${points} урона`;
      } else {
        result = `Промах · ${score} против КД ${ac}`;
      }
    }
    const broken: string[] = [];
    for (const { id, target, points } of damage) {
      if (points <= 0 || ![...combat.actors.values()].some(actor => actor.faith?.caster === id)) continue;
      if (points >= target.hp) {
        broken.push(id);
        continue;
      }
      const checks = roll(20);
      diceResults.push(...checks);
      if (checks[0].value + modifier(target.scores.con) < Math.max(10, Math.floor(points / 2))) broken.push(id);
    }
    const finishRoll = showRoll(diceResults, title, result);
    if (damage.length) await new Promise(resolve => setTimeout(resolve, 220));
    for (const { id, target, points } of damage) {
      if (points > 0) stage.lean(id, command.id, true);
      receiveDamage(target, points);
      if (command.kind === 'cast' && command.spell === 'frost') target.slowed = true;
    }
    for (const id of broken) {
      expireFaith(combat.actors.values(), id);
      addLog(`${models[pieces.get(id)!.model].name} · Потеря концентрации.`);
    }
    await finishRoll;
    addLog(`${models[attacker.model].name} · ${title}. ${result}`);
    message(`${title} · ${result}`);
    updateUi();
  }

  function preview(event: PointerEvent) {
    if (opening || rolling) return;
    if (event.buttons !== 0) {
      clearHover(event.buttons & 6 ? 'camera' : 'default');
      return;
    }
    if (mode.kind === 'terrain' || mode.kind === 'river') {
      const hex = terrainHex(event);
      if (hex && (mode.kind !== 'river' || !riverPlacementError(hex, mode.path))) {
        stage.previewTerrain(hex);
        viewport.dataset.cursor = 'add';
      } else {
        clearHover('blocked');
      }
      return;
    }
    if (mode.kind === 'attack' || mode.kind === 'shove' || mode.kind === 'cast') {
      const hit = stage.pick(event, mode.kind !== 'cast' || !spells[mode.spell].radius);
      const plan = targetPlan(mode, hit.point, hit.id);
      stage.showSpellArea(plan?.area ?? []);
      const ranged = mode.kind === 'attack' && weapons[actorFor(mode.id)!.weapon].range > 5;
      if ((ranged || (mode.kind === 'cast' && mode.spell === 'frost')) && plan?.targets[0]) {
        stage.showAttackArc(mode.id, plan.targets[0].id);
      }
      else stage.showAttackArc();
      viewport.dataset.cursor = plan ? mode.kind !== 'cast' ? (ranged ? 'bow' : 'sword') :
        mode.spell === 'faith' ? 'shield' : 'spell' : 'blocked';
      return;
    }
    const explicit = explicitPlacement();
    const hit = stage.pick(event, !explicit);
    const selected = selectedId ? pieces.get(selectedId) : undefined;
    const implicit = !hit.id && selected && !isBusy(selected.id) && isMiniature(selected.model) ? selected : undefined;
    const item = explicit || implicit;
    const placement = hit.point && item ? destination(hit.point, item.model) : undefined;
    if (!placement || !item) {
      const hovered = hit.id ? pieces.get(hit.id) : undefined;
      clearHover(explicit ? 'blocked' : hovered ?
        isBusy(hovered.id) ? 'wait' : isMiniature(hovered.model) ? 'miniature' : 'object' :
        hit.point && implicit ? 'blocked' : undefined);
      return;
    }
    const unitMove = rangeActive && isMiniature(item.model) && placement.kind === 'hex';
    const route = unitMove && placement.kind === 'hex' ? routes.get(hexKey(placement.hex)) : undefined;
    const valid = unitMove ? Boolean(route) : available(placement, item.model, item.rotation, item.id);
    viewport.dataset.cursor = valid ? mode.kind === 'add' ? 'add' : mode.kind === 'climb' || mode.kind === 'jump' ?
      mode.kind : 'move' : 'blocked';
    stage.preview(placement, item.model, item.rotation, valid, unitMove && item.model !== 'colossus');
    stage.showRoute(route?.path ?? [], movementFor(item.model, item.rotation));
    showDistance(route, unitMove && !valid);
  }

  function terrainHex(event: PointerEvent) {
    if (moving.size) return;
    const { point } = stage.pick(event, false);
    if (!point) return;
    const hex = nearestHex(point);
    return isPlayable(hex, board.radius, board.playable) ? hex : undefined;
  }

  function isWater(hex: Hex) {
    return waterPaths(board).some(path => path.some(cell => hexKey(cell) === hexKey(hex)));
  }

  function riverPlacementError(hex: Hex, draft: Hex[]) {
    if (heightAt(hex, board.heights) !== (board.floorElevation ?? 0)) return 'Русло нужно проложить по гексам одной высоты.';
    if (isWater(hex) || draft.some(cell => hexKey(cell) === hexKey(hex))) return 'Этот гекс уже занят руслом.';
    const last = draft.at(-1);
    if (last && feetBetween(last, hex) !== 5) return 'Продолжите русло на соседнем гексе.';
  }

  function refreshRiverDraft(path: Hex[]) {
    stage.refreshRivers(path);
    updateUi();
    if (path.length === 1) stage.showRange(path);
    message(path.length > 1 ? `Гексов в русле — ${path.length}. Продолжите или сохраните ручей.` :
      path.length ? 'Выберите соседний гекс, чтобы начать русло.' : 'Выберите начальный гекс ручья.');
  }

  function movePiece(piece: Piece, placement: Placement) {
    if (isBusy(piece.id)) return;
    if (shared()) {
      if (isMiniature(piece.model) && placement.kind === 'hex') {
        submit({ kind: 'move', id: piece.id, hex: placement.hex, travel: travelMode() });
      } else submit({ kind: 'edit', id: piece.id, placement, rotation: piece.rotation });
      return;
    }
    if (placementKey(piece.placement) === placementKey(placement)) {
      select(piece.id);
      return;
    }
    if (!available(placement, piece.model, piece.rotation, piece.id)) {
      message(placement.kind === 'hex' ? 'Здесь нет свободного места для объекта.' : 'Это ребро сейчас недоступно.', true);
      return;
    }
    if (!isMiniature(piece.model)) {
      piece.placement = placement;
      stage.update(piece);
      select(piece.id);
      message('Объект перемещён.');
      sound.play('land');
      return;
    }
    const route = placement.kind === 'hex' ? routes.get(hexKey(placement.hex)) : undefined;
    const actor = actorFor(piece.id)!;
    if (!route || (combat.encounter && !spendMovement(actor, route.cost))) {
      message('До этого гекса нет доступного маршрута на текущий ход.', true);
      return;
    }
    const { path } = route;
    const movement = movementFor(piece.model, piece.rotation);
    if (actor.conditions.prone) movement.flight = false;
    const travel = travelMode();
    const inAir = (movement.flight && travel === 'walk') || travel === 'jump';
    const steps = inAir ? [path[path.length - 1]] : path.slice(1);
    actor.runUp = inAir || travel === 'climb' ? 0 : actor.runUp + (path.length - 1) * 5;
    const reserved = steps.flatMap((hex, index): Placement[] => {
      const destinationCells = footprint(hex, movement);
      const edges = inAir ? [] : [
        ...internalEdges(destinationCells),
        ...footprint(path[index], movement).map((from, cell) => edgeBetween(from, destinationCells[cell])),
      ];
      return [...destinationCells.map((hex): Placement => ({ kind: 'hex', hex })),
        ...edges.map((edge): Placement => ({ kind: 'edge', edge }))];
    });
    moving.set(piece.id, { destination: placement, reserved });
    sound.play('move');
    select(piece.id);
    stage.animateMove(piece, path, floorPieces(), () => {
      piece.placement = placement;
      moving.delete(piece.id);
      sound.play('land');
      const kind = travel === 'jump' ? 'Прыжок' : travel === 'climb' ? 'Лазание' : movement.flight ? 'Полёт' : 'Перемещение';
      addLog(`${models[piece.model].name} · ${kind} · ${route.cost} фт.`);
      updateUi();
      if (selectedId === piece.id && mode.kind === 'select') message('Фигурка перемещена.');
      if (lastPointer) preview(lastPointer);
      else clearHover();
    }, travel);
  }

  stage.canvas.addEventListener('pointermove', event => {
    lastPointer = event;
    preview(event);
  });
  stage.canvas.addEventListener('pointerleave', () => {
    lastPointer = undefined;
    clearHover();
  });
  stage.canvas.addEventListener('pointerdown', event => {
    if (!rolling) dice.dismiss();
    if (event.button === 0 && event.isPrimary) pressedAt = { id: event.pointerId, x: event.clientX, y: event.clientY };
    else {
      pressedAt = undefined;
      clearHover(event.button > 0 ? 'camera' : undefined);
    }
  });
  stage.canvas.addEventListener('pointercancel', () => { pressedAt = undefined; clearHover(); });
  stage.canvas.addEventListener('pointerup', event => {
    if (event.button !== 0) {
      preview(event);
      return;
    }
    if (opening || rolling || !event.isPrimary) return;
    const pressed = pressedAt;
    pressedAt = undefined;
    if (!pressed || pressed.id !== event.pointerId ||
        Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 5) return;
    lastPointer = event;
    if (mode.kind === 'river') {
      const hex = terrainHex(event);
      if (!hex) {
        message('Выберите гекс на поле.', true);
        return;
      }
      const error = riverPlacementError(hex, mode.path);
      if (error) {
        message(error, true);
        return;
      }
      mode.path.push(hex);
      refreshRiverDraft(mode.path);
      clearHover();
      sound.play('select');
      return;
    }
    if (mode.kind === 'terrain') {
      const hex = terrainHex(event);
      if (!hex) {
        message('Выберите гекс на поле.', true);
        return;
      }
      const key = hexKey(hex);
      if (submit({ kind: 'terrain', floor, hex, tool: mode.tool })) return;
      if (mode.tool === 'raise' || mode.tool === 'lower') {
        const after = heightAt(hex, board.heights) + (mode.tool === 'raise' ? 5 : -5);
        const baseHeight = board.floorElevation ?? 0;
        if (board.floorStairs?.some(stairs => hexKey(floor === 1 ? stairs.lower : stairs.upper) === key)) {
          message('Площадку межэтажной лестницы нельзя поднять или опустить.', true);
          return;
        }
        if (after < baseHeight || after > baseHeight + 30 || isWater(hex)) {
          message('Допустимая высота — до 30 фт над уровнем этажа. Русло остаётся на уровне этажа.', true);
          return;
        }
        const neighboring = floorPieces().filter(piece => piece.placement.kind === 'edge'
          ? hexKey(piece.placement.edge.hex) === key || hexKey(neighbor(piece.placement.edge)) === key
          : occupiedCells(piece).some(cell => hexKey(cell) === key));
        if (neighboring.some(piece => piece.model === 'stairs' || occupiedCells(piece).length > 1)) {
          message('Сначала освободите гекс от лестниц и фигурок, занимающих несколько клеток.', true);
          return;
        }
        if (after) board.heights!.set(key, after);
        else board.heights!.delete(key);
        stage.refreshTerrain(hex);
        neighboring.forEach(piece => stage.update(piece));
        message(`Высота гекса · ${after} фт.`);
      } else {
        const rough = mode.tool === 'rough';
        if (board.terrain.has(key) !== rough) {
          if (rough) board.terrain.add(key);
          else board.terrain.delete(key);
          stage.refreshTerrain(hex);
        }
        message(rough ? 'Завал · шаг стоит 10 фт.' : 'Ровный гекс · шаг стоит 5 фт.');
      }
      updateUi();
      preview(event);
      return;
    }
    if (mode.kind === 'attack' || mode.kind === 'shove' || mode.kind === 'cast') {
      const hit = stage.pick(event, mode.kind !== 'cast' || !spells[mode.spell].radius);
      const plan = targetPlan(mode, hit.point, hit.id);
      if (plan) {
        if (submit({ kind: mode.kind, id: mode.id, spell: mode.kind === 'cast' ? mode.spell : undefined,
          target: plan.targets[0]?.id, hex: hit.point ? nearestHex(hit.point) : undefined, inspiration: useInspiration })) {
          useInspiration = false;
        } else void resolveTarget(mode, plan.targets);
      }
      else message('Выберите цель в пределах дальности и видимости.', true);
      return;
    }
    const explicit = explicitPlacement();
    const hit = stage.pick(event, !explicit);
    if (explicit) {
      const placement = hit.point && destination(hit.point, explicit.model);
      if (!placement) {
        message(models[explicit.model].category === 'wall' ? 'Выберите ребро между гексами или на краю поля.' :
          'Выберите гекс на поле.', true);
        return;
      }
      if (explicit.id) movePiece(pieces.get(explicit.id)!, placement);
      else if (available(placement, explicit.model, explicit.rotation)) {
        if (submit({ kind: 'add', model: explicit.model, placement, floor })) return;
        const piece = { id: `added-${nextId++}`, model: explicit.model, placement, rotation: 0, floor };
        pieces.set(piece.id, piece);
        dropping.add(piece.id);
        const newActor = actorFor(piece.id);
        if (newActor && combat.encounter) {
          const dex = modifier(newActor.scores.dex);
          combat.encounter.order.push({ id: piece.id, dex, score: roll(20)[0].value + dex });
          sortInitiative(combat.encounter.order);
          if (!combat.encounter.active) {
            combat.encounter.active = piece.id;
            startTurn(piece.id);
          }
        }
        updateUi();
        message(`${models[piece.model].name} · Щёлкните, чтобы добавить следующий объект.`);
        sound.play('move');
        stage.place(piece, () => {
          dropping.delete(piece.id);
          sound.play('land');
          if (selectedId === piece.id || board.floorStairs?.length) updateUi();
        });
        preview(event);
      } else {
        message(explicit.model === 'stairs' ? 'Лестнице нужно свободное ребро между гексами с перепадом 5 фт.' :
          placement.kind === 'hex' ? 'Здесь нет свободного места для объекта.' : 'Это ребро сейчас недоступно.', true);
      }
      return;
    }
    if (hit.id) {
      sound.play('select');
      select(hit.id);
      return;
    }
    const piece = selectedId ? pieces.get(selectedId) : undefined;
    if (piece && hit.point && isMiniature(piece.model) && !isBusy(piece.id)) {
      const placement = destination(hit.point, piece.model);
      if (placement) movePiece(piece, placement);
      else message('Выберите гекс на поле.', true);
    } else {
      select();
    }
  });

  categoryList.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-category]');
    if (!button) return;
    category = button.dataset.category as Category;
    if (mode.kind === 'add' && models[mode.model].category !== category) select();
    renderCatalog();
    updateUi();
  });

  catalog.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-model]');
    if (!button) return;
    const model = button.dataset.model as ModelId;
    if (mode.kind === 'add' && mode.model === model) {
      select();
      return;
    }
    select();
    mode = { kind: 'add', model };
    clearHover();
    sound.play('select');
    message(models[model].category === 'wall' ? 'Наведите на ребро и щёлкните, чтобы поставить стену.' :
      'Наведите на свободный гекс и щёлкните, чтобы разместить объект.');
    updateUi();
  });

  selectTool.addEventListener('click', () => select());
  function toggleMovement(kind: 'move' | 'climb' | 'jump' = 'move') {
    if (!selectedId || moveTool.disabled) return;
    if (mode.kind === kind) {
      select(selectedId);
      return;
    }
    mode = { kind, id: selectedId };
    clearHover();
    sound.play('select');
    updateUi();
    const piece = pieces.get(selectedId)!;
    if (kind === 'jump') {
      message(routes.size ? 'Прыжок · выберите гекс приземления.' : 'Нет места для прыжка. Для дальнего прыжка нужен разбег 10 фт.');
      return;
    }
    if (kind === 'climb') {
      message('Лазание · каждый фут подъёма или спуска стоит 2 фт движения.');
      return;
    }
    message(piece.placement.kind === 'edge' ? 'Выберите новое ребро для стены.' :
      isMiniature(piece.model) ? 'Выберите подсвеченный гекс для перемещения.' : 'Выберите свободный гекс.');
  }
  moveTool.addEventListener('click', () => toggleMovement());

  rotateTool.addEventListener('click', () => {
    const piece = selectedId ? pieces.get(selectedId) : undefined;
    if (!piece || isBusy(piece.id)) return;
    if (piece.placement.kind === 'edge') {
      const { hex, side } = piece.placement.edge;
      const next: Placement = { kind: 'edge', edge: { hex, side: (side + 1) % 6 } };
      if (!available(next, piece.model, piece.rotation, piece.id)) {
        message('Соседнее ребро недоступно.', true);
        return;
      }
      if (submit({ kind: 'edit', id: piece.id, placement: next, rotation: piece.rotation })) return;
      piece.placement = next;
    } else {
      const rotation = (piece.rotation + 1) % 6;
      if (!available(piece.placement, piece.model, rotation, piece.id)) {
        message('Для поворота не хватает места.', true);
        return;
      }
      if (submit({ kind: 'edit', id: piece.id, placement: piece.placement, rotation })) return;
      piece.rotation = rotation;
    }
    stage.update(piece);
    select(piece.id);
    message('Объект повёрнут.');
    sound.play('select');
  });

  removeTool.addEventListener('click', () => {
    if (!selectedId || isBusy(selectedId)) return;
    const removed = selectedId;
    if (submit({ kind: 'remove', id: removed })) return;
    stage.remove(removed);
    pieces.delete(removed);
    combat.actors.delete(removed);
    expireFaith(combat.actors.values(), removed);
    if (combat.encounter?.active === removed) {
      const next = advanceTurn(combat.encounter, id => (actorFor(id)?.hp ?? 0) > 0);
      if (next) startTurn(next);
    }
    if (combat.encounter) combat.encounter.order = combat.encounter.order.filter(entry => entry.id !== removed);
    select();
    message('Объект удалён.');
    sound.play('remove');
  });
  cameraReset.addEventListener('click', () => {
    clearHover();
    stage.resetCamera();
  });
  window.addEventListener('keydown', event => {
    if (!opening && !rolling && !dialog.open && event.key === 'Escape') select();
  });
  soundTool.addEventListener('click', () => {
    const audible = sound.toggle();
    soundTool.setAttribute('aria-pressed', String(audible));
    soundTool.title = audible ? 'Выключить звук' : 'Включить звук';
    soundTool.innerHTML = icon(audible ? 'sound' : 'mute');
  });
  sceneTabs.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-scene]');
    if (button) {
      const next = button.dataset.scene as SceneId;
      if (next !== sceneId && !submit({ kind: 'scene', scene: next })) openScene(next);
    }
  });
  sessionToggle.addEventListener('click', () => setLeftPanel(sessionPanel.hidden ? 'session' : undefined));
  floorSwitcher.addEventListener('click', event => {
    const level = Number((event.target as Element).closest<HTMLButtonElement>('[data-floor]')?.dataset.floor);
    if (level === 1 || level === 2) switchFloor(level);
  });
  catalogToggle.addEventListener('click', () => setLeftPanel(libraryPanel.hidden ? 'catalog' : undefined));
  element('catalog-close').addEventListener('click', () => {
    setLeftPanel();
    catalogToggle.focus();
  });
  settingsToggle.addEventListener('click', () => setLeftPanel(settingsPanel.hidden ? 'settings' : undefined));
  element('settings-close').addEventListener('click', () => {
    setLeftPanel();
    settingsToggle.focus();
  });
  settingsPanel.addEventListener('click', event => {
    const preset = (event.target as Element).closest<HTMLButtonElement>('button[data-preset]')?.dataset.preset;
    if (preset) saveCameraView(cameraPresets[preset as keyof typeof cameraPresets]);
  });
  for (const slider of [elevationInput, azimuthInput, fovInput]) {
    slider.addEventListener('input', () => saveCameraView({
      azimuth: azimuthInput.valueAsNumber, elevation: elevationInput.valueAsNumber, fov: fovInput.valueAsNumber,
    }));
  }
  stage.onCameraChange(() => { if (!settingsPanel.hidden) syncCameraControls(); });
  terrainTools.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-terrain]');
    if (!button || opening || rolling || moving.size) return;
    const tool = button.dataset.terrain as TerrainTool | 'river';
    const cancel = tool === 'river' ? mode.kind === 'river' : mode.kind === 'terrain' && mode.tool === tool;
    select();
    if (cancel) return;
    if (tool === 'river') {
      mode = { kind: 'river', path: [] };
      clearHover();
      refreshRiverDraft(mode.path);
      return;
    }
    mode = { kind: 'terrain', tool };
    clearHover();
    updateUi();
    message(tool === 'rough' ? 'Щёлкните по гексам, чтобы добавить завалы.' : tool === 'plain' ?
      'Щёлкните по гексам, чтобы убрать завалы.' : 'Выберите гекс, чтобы изменить высоту. Лестницы доступны в разделе «Стены».');
  });
  riverUndo.addEventListener('click', () => {
    if (mode.kind !== 'river') return;
    mode.path.pop();
    refreshRiverDraft(mode.path);
  });
  riverApply.addEventListener('click', () => {
    if (mode.kind !== 'river' || mode.path.length < 2) return;
    if (submit({ kind: 'river', floor, path: mode.path })) return;
    board.rivers!.push(mode.path);
    mode.path.forEach(hex => board.terrain.add(hexKey(hex)));
    select();
    message('Ручей сохранён. Переход через русло стоит 10 фт за гекс.');
    sound.play('land');
  });
  riverCancel.addEventListener('click', () => select());
  combatToggle.addEventListener('click', () => setInitiative(initiativePanel.hidden));
  inspectorToggle.addEventListener('click', () => {
    inspectOpen = !inspectOpen;
    if (inspectOpen && compactPanels.matches) {
      setLeftPanel();
      setInitiative(false);
    }
    syncInspector();
  });
  compactPanels.addEventListener('change', () => {
    if (compactPanels.matches && !settingsPanel.hidden) setLeftPanel('settings');
    else if (compactPanels.matches && !libraryPanel.hidden) setLeftPanel('catalog');
    else if (compactPanels.matches && !initiativePanel.hidden) setInitiative(true);
    else if (!compactPanels.matches && selectedId) {
      inspectOpen = true;
      syncInspector();
    }
  });
  fogObserver.addEventListener('change', () => select(fogObserver.value || undefined));
  fogViewSelect.addEventListener('change', () => {
    fogView = fogViewSelect.value as FogView;
    writeSetting('gran.fog-view', fogView);
    if (fogView !== 'personal') select();
    else updateUi();
  });
  element('fog-toggle').addEventListener('click', () => {
    if (submit({ kind: 'fog', value: !combat.fog })) return;
    combat.fog = !combat.fog;
    updateUi();
  });
  densityInput.addEventListener('input', () => {
    stage.setFogDensity(densityInput.valueAsNumber / 100);
    element<HTMLOutputElement>('fog-density-value').value = `${densityInput.value}%`;
    writeSetting('gran.fog-density', densityInput.value);
  });
  element('lighting-toggle').addEventListener('click', () => {
    if (submit({ kind: 'lighting', value: !lightingEnabled })) return;
    lightingEnabled = !lightingEnabled;
    writeSetting('gran.lighting', lightingEnabled ? 'on' : 'off');
    stage.setLighting(lightingEnabled);
    updateUi();
  });
  logToggle.addEventListener('click', () => {
    logPanel.hidden = !logPanel.hidden;
    logToggle.setAttribute('aria-expanded', String(!logPanel.hidden));
    if (!logPanel.hidden) renderCombat();
  });
  element('manual-roll').addEventListener('click', () => {
    if (opening || rolling) return;
    if (submit({ kind: 'roll', die: Number(element<HTMLSelectElement>('manual-die').value) as Die })) return;
    const [result] = roll(Number(element<HTMLSelectElement>('manual-die').value) as Die);
    void showRoll([result], `Бросок d${result.die}`, String(result.value)).then(() => {
      addLog(`d${result.die} · ${result.value}`);
      renderCombat();
    });
  });
  initiativePanel.addEventListener('click', async event => {
    if (opening || rolling || moving.size || (board.floorStairs?.length && dropping.size)) return;
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.dataset.participant) {
      select(button.dataset.participant);
      return;
    }
    const turn = button.dataset.turn;
    if ((turn === 'start' || turn === 'next' || turn === 'stop' || turn === 'rest') &&
        submit({ kind: 'turn', action: turn, id: assigned() ?? selectedId })) return;
    if (turn === 'start') {
      const results: Roll[] = [];
      const order: Initiative[] = [];
      for (const piece of pieces.values()) {
        const actor = actorFor(piece.id);
        if (!actor || actor.hp <= 0) continue;
        const [result] = roll(20);
        const dex = modifier(actor.scores.dex);
        results.push(result);
        order.push({ id: piece.id, dex, score: result.value + dex });
      }
      if (!order.length) {
        message('На поле нет фигурок, способных начать бой.', true);
        return;
      }
      sortInitiative(order);
      const first = order[0];
      await showRoll(results, 'Инициатива', `${models[pieces.get(first.id)!.model].name} ходит первым · ${first.score}`);
      combat.encounter = { order, active: first.id, round: 1 };
      startTurn(first.id);
      addLog('Бой начался · раунд 1.');
      select(first.id);
    } else if (turn === 'next' && combat.encounter) {
      dice.dismiss();
      const current = combat.encounter.active ? actorFor(combat.encounter.active) : undefined;
      if (current) endTurn(current);
      const id = advanceTurn(combat.encounter, candidate => (actorFor(candidate)?.hp ?? 0) > 0);
      if (id) {
        startTurn(id);
        select(id);
        message(`Раунд ${combat.encounter.round} · ${models[pieces.get(id)!.model].name}`);
      } else {
        select();
        message('На поле больше нет фигурок, способных ходить.');
      }
    } else if (turn === 'stop') {
      combat.encounter = undefined;
      combat.actors.forEach(actor => { actor.dodging = actor.slowed = false; });
      select(selectedId);
      message('Бой завершён.');
    } else if (turn === 'rest' && !combat.encounter) {
      for (const piece of pieces.values()) {
        const actor = actorFor(piece.id);
        const fresh = makeActor(piece.model);
        if (!actor || !fresh) continue;
        Object.assign(actor, { hp: fresh.maxHp, slots: fresh.slots, recovery: fresh.recovery, slowed: false, faith: undefined, conditions: {} });
        beginTurn(actor);
      }
      updateUi();
      message('Отдых завершён. ОЗ и ресурсы восстановлены.');
    }
  });
  actionPanel.addEventListener('click', async event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]');
    const id = selectedId;
    if (!button || !id || rolling) return;
    const action = button.dataset.action;
    const actor = actorFor(id)!;
    const piece = pieces.get(id)!;
    dice.dismiss();
    if (action === 'book') {
      dialog.innerHTML = spellBookDetails(models[piece.model].name, actor, canUseAction(id), canUseBonus(id));
      dialog.showModal();
      return;
    }
    if (action === 'stairs') {
      travelFloor(piece);
      return;
    }
    if (action === 'move' || action === 'climb' || action === 'jump') {
      toggleMovement(action);
      return;
    }
    if ((action === 'stand' || action === 'recovery' || action === 'dash' || action === 'dodge' || action === 'observe') &&
        submit({ kind: action, id })) return;
    if (action === 'stand' && canAct(id) && actor.conditions.prone) {
      const cost = Math.floor((combat.encounter ? actor.turnSpeed : actor.speed) / 2);
      if (combat.encounter && !spendMovement(actor, cost)) return;
      delete actor.conditions.prone;
      mode = { kind: 'select' };
      clearHover();
      addLog(`${models[piece.model].name} · Встал · ${cost} фт движения.`);
      message(`Встал · ${cost} фт движения.`);
      updateUi();
      return;
    }
    if (action === 'recovery' && canAct(id) && actor.bonus && actor.recovery) {
      mode = { kind: 'select' };
      clearHover();
      const rolls = roll(10);
      const healing = Math.min(actor.maxHp - actor.hp, rollTotal(rolls) + 3);
      actor.bonus = false;
      actor.recovery = false;
      await showRoll(rolls, 'Второе дыхание', `+${healing} ОЗ`);
      actor.hp += healing;
      addLog(`${models[piece.model].name} · Второе дыхание, +${healing} ОЗ.`);
    } else if (canUseAction(id)) {
      if (action === 'attack' || action === 'shove') {
        mode = { kind: action, id };
        clearHover();
        message(action === 'shove' ? 'Выберите соседнюю фигурку, чтобы сбить с ног.' :
          `Выберите цель для атаки · ${weapons[actor.weapon].range} фт.`);
      } else if (combat.encounter && action === 'dash') {
        mode = { kind: 'select' };
        clearHover();
        actor.movement += actor.turnSpeed;
        actor.action = false;
        addLog(`${models[piece.model].name} · Рывок · +${actor.turnSpeed} фт.`);
        message(`Рывок · осталось ${actor.movement} фт.`);
      } else if (combat.encounter && action === 'dodge') {
        mode = { kind: 'select' };
        clearHover();
        actor.dodging = true;
        actor.action = false;
        addLog(`${models[piece.model].name} · Уклонение.`);
        message('Уклонение действует до начала следующего хода.');
      } else if (action === 'observe' && piece.placement.kind === 'hex') {
        mode = { kind: 'select' };
        clearHover();
        if (combat.encounter) actor.action = false;
        const cell = piece.placement.hex;
        const light = lightingEnabled ? lightAt(board, cell) : 'bright';
        const dark = light === 'dark' && !actor.darkvision;
        const dim = light === 'dim' ? !actor.darkvision : light === 'dark' && Boolean(actor.darkvision);
        const rolls = dark ? [] : roll(20, dim ? 2 : 1);
        const result = dark ? 'В темноте детали не видны.' :
          `${Math.min(...rolls.map(item => item.value)) + modifier(actor.scores.wis)}${dim ? ' · помеха за полумрак' : ''}`;
        if (rolls.length) await showRoll(rolls, 'Восприятие', result);
        addLog(`${models[piece.model].name} · Восприятие · ${result}`);
        message(result);
      }
    }
    updateUi();
  });
  dialog.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-spell]');
    if (!button || !selectedId) return;
    const spell = button.dataset.spell as SpellId;
    const actor = actorFor(selectedId)!;
    const data: Spell = spells[spell];
    if (!(data.effect === 'faith' ? canUseBonus(selectedId) : canUseAction(selectedId))) return;
    if (!actor.book.includes(spell) || (data.level !== 0 && !actor.slots[data.level])) return;
    dialog.close();
    clearHover();
    mode = { kind: 'cast', spell, id: selectedId };
    message(`${data.name} · ${data.radius ? 'Укажите центр области' : 'Выберите цель'} · ${data.range} фт.`);
    updateUi();
  });
  selectionDetail.addEventListener('change', event => {
    if (!selectedId || combat.encounter || rolling || isBusy(selectedId)) return;
    const input = event.target as HTMLInputElement | HTMLSelectElement;
    const actor = actorFor(selectedId)!;
    const slot = input.hasAttribute('data-inspiration') ? 'inspiration' : input.dataset.equip;
    if ((slot === 'inspiration' || slot === 'weapon' || slot === 'armor' || slot === 'shield') &&
        submit({ kind: 'equip', id: selectedId, slot,
          value: slot === 'inspiration' || slot === 'shield' ? (input as HTMLInputElement).checked : input.value })) return;
    if (input.hasAttribute('data-inspiration')) actor.inspiration = (input as HTMLInputElement).checked;
    switch (input.dataset.equip) {
      case 'weapon': equipWeapon(actor, input.value as WeaponId); break;
      case 'armor': if (actor.carried.armor.includes(input.value as ArmorId)) actor.armor = input.value as ArmorId; break;
      case 'shield': actor.shield = actor.carried.shield && weapons[actor.weapon].hands !== 2 && (input as HTMLInputElement).checked;
    }
    updateUi();
  });
  actionPanel.addEventListener('change', event => {
    if ((event.target as HTMLElement).id === 'party-inspiration') useInspiration = (event.target as HTMLInputElement).checked;
  });
  sessionUi = mountSession({
    current: captureParty,
    load: party => { importedParty = party; renderReplica({ party, digest: null }); },
    update: updateUi,
    open: () => setLeftPanel('session'),
    close: () => setLeftPanel(),
    ready: () => !opening && !rolling && !moving.size && !dropping.size,
  }, link);
  openScene('courtyard');
}

selectTool.disabled = cameraReset.disabled = soundTool.disabled = true;
status.textContent = 'Загружаются модели…';
loadAssets().then(createAsset => {
  cameraReset.disabled = soundTool.disabled = false;
  start(createAsset);
}).catch(error => {
  element('stage').replaceChildren();
  const notice = element('scene-error');
  notice.hidden = false;
  notice.textContent = 'Не удалось запустить 3D-сцену. Проверьте загрузку моделей и поддержку WebGL 2.';
  selectTool.disabled = cameraReset.disabled = soundTool.disabled = true;
  for (const button of categoryList.querySelectorAll('button')) button.disabled = true;
  console.error(error);
});
