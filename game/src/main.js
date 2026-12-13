// Tidewatch: Lantern Shoal — game controller. Owns the screen state machine
// (title / battle / paused / map cleared / victory / defeat), mouse and keyboard
// input, the animation queue that plays engine events back, and the button layout
// the renderer draws. Rules are in engine.js, painting in render.js.

import { CLASSES, DIFFICULTIES, MAPS, SKILLS } from './data.js';
import {
  addLog, beginPhase, canAttackFrom, carriedHp, checkOutcome, createBattle, forecast,
  key, livingUnits, manhattan, pathTo, planEnemyActivation, reachableTiles,
  resolveAttack, resolveSkill, skillTargets, turnOrder, unitAt,
} from './engine.js';
import { BOARD, PANEL, STAGE_H, STAGE_W, drawScene, tileAtPixel, tileCenter } from './render.js';
import { isMuted, playCue, toggleMute, unlockAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const baseSeed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const game = {
  screen: 'title',
  difficulty: 'standard',
  mapIndex: 0,
  state: createBattle(0, 'standard', baseSeed),
  campaignStats: { damageDealt: 0, damageTaken: 0, healing: 0, roundsPlayed: 0 },
  mapsCleared: 0,
  selected: null,
  cardUnit: null,
  reachable: null,
  skillMode: false,
  pendingTarget: null, // { unit, kind: 'attack' | 'skill' }
  hoverTile: null,
  cursor: { x: 1, y: 4 },
  cursorActive: false,
  undo: null, // { unit, x, y }
  busy: false,
  banner: null,
  floaters: [],
  projectiles: [],
  bolts: [],
  ghosts: [],
  unitAnim: new Map(),
  shake: 0,
  hoverButton: null,
  time: 0,
  shotMode: false,
};

function announce(message) {
  statusEl.textContent = message;
}

function showBanner(title, sub = '') {
  game.banner = { title, sub, life: 2.2 };
}

// ---------------------------------------------------------------- animation

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function addFloater(px, py, textValue, colour, size = 19) {
  game.floaters.push({ x: px, y: py, text: textValue, colour, size, life: 1.25 });
}

function floaterAt(unit, textValue, colour, size) {
  const { px, py } = tileCenter(unit.x, unit.y);
  addFloater(px, py - 44, textValue, colour, size);
}

/** Tween a unit figure along a tile path; resolves when it arrives. */
async function animateMove(unit, path) {
  if (!path || path.length < 2) return;
  playCue('move');
  for (let i = 1; i < path.length; i += 1) {
    const from = tileCenter(path[i - 1].x, path[i - 1].y);
    const to = tileCenter(path[i].x, path[i].y);
    const steps = 9;
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      game.unitAnim.set(unit.id, {
        px: from.px + (to.px - from.px) * t,
        py: from.py + (to.py - from.py) * t - Math.sin(t * Math.PI) * 7,
        flash: 0,
      });
      await sleep(16);
    }
  }
  game.unitAnim.delete(unit.id);
}

async function animateProjectile(attacker, defender, colour) {
  const from = tileCenter(attacker.x, attacker.y);
  const to = tileCenter(defender.x, defender.y);
  const projectile = { x: from.px, y: from.py - 22, vx: 0, vy: 0, colour };
  game.projectiles.push(projectile);
  const steps = 11;
  for (let s = 1; s <= steps; s += 1) {
    const t = s / steps;
    const nx = from.px + (to.px - from.px) * t;
    const ny = (from.py - 22) + (to.py - 22 - (from.py - 22)) * t - Math.sin(t * Math.PI) * 26;
    projectile.vx = (nx - projectile.x) * 60;
    projectile.vy = (ny - projectile.y) * 60;
    projectile.x = nx;
    projectile.y = ny;
    await sleep(15);
  }
  game.projectiles = game.projectiles.filter((p) => p !== projectile);
}

async function animateLunge(attacker, defender) {
  const home = tileCenter(attacker.x, attacker.y);
  const target = tileCenter(defender.x, defender.y);
  const dx = Math.sign(target.px - home.px) * 17;
  const dy = Math.sign(target.py - home.py) * 10;
  for (const t of [0.4, 0.8, 1, 0.6, 0.25, 0]) {
    game.unitAnim.set(attacker.id, { px: home.px + dx * t, py: home.py + dy * t, flash: 0 });
    await sleep(34);
  }
  game.unitAnim.delete(attacker.id);
}

/** Play back the events an engine action produced: lunges, shots, numbers, sounds. */
async function playEvents(events) {
  for (const event of events) {
    if (event.type === 'attack') {
      playCue(event.sound);
      const ranged = manhattan(event.attacker.x, event.attacker.y, event.defender.x, event.defender.y) > 1;
      if (ranged) await animateProjectile(event.attacker, event.defender, CLASSES[event.attacker.classId].colour);
      else await animateLunge(event.attacker, event.defender);
    } else if (event.type === 'skill') {
      const sounds = { aegis: 'shield', mend: 'heal', tempest: 'thunder', venom: 'harpoon', pierce: 'harpoon', hex: 'poison', toll: 'bell' };
      playCue(sounds[event.skillId] || 'bolt');
      if (event.skillId === 'toll') game.shake = 9;
      floaterAt(event.unit, SKILLS[event.skillId].name, '#cdbcf5', 17);
      await sleep(230);
    } else if (event.type === 'lightning') {
      const { px, py } = tileCenter(event.unit.x, event.unit.y);
      game.bolts.push({ x: px, y: py - 16, life: 1 });
      await sleep(90);
    } else if (event.type === 'damage') {
      playCue(event.label === 'CRIT' ? 'crit' : 'hit');
      const anim = game.unitAnim.get(event.unit.id) || { ...tileCenter(event.unit.x, event.unit.y), flash: 0 };
      anim.flash = 1;
      game.unitAnim.set(event.unit.id, anim);
      floaterAt(event.unit, event.label ? `${event.label} -${event.amount}` : `-${event.amount}`,
        event.label === 'CRIT' ? '#ffd977' : event.unit.side === 'player' ? '#ff9d8a' : '#ffe9a8',
        event.label === 'CRIT' ? 24 : 20);
      await sleep(240);
      game.unitAnim.delete(event.unit.id);
    } else if (event.type === 'shieldHit') {
      floaterAt(event.unit, `shield -${event.amount}`, '#57c7d4', 15);
      await sleep(120);
    } else if (event.type === 'miss') {
      playCue('miss');
      floaterAt(event.unit, 'MISS', '#c7d5e0', 17);
      await sleep(220);
    } else if (event.type === 'heal') {
      playCue('heal');
      floaterAt(event.unit, `+${event.amount} HP`, '#a8e6b0', 19);
      await sleep(200);
    } else if (event.type === 'status') {
      const labels = { poison: 'POISONED', stun: 'STUNNED', shield: 'SHIELDED', blind: 'BLINDED', haste: 'HASTED', slow: 'SLOWED', guard: 'GUARDING' };
      floaterAt(event.unit, labels[event.kind] || event.kind, '#ffd977', 15);
      if (event.kind === 'stun') playCue('stun');
      if (event.kind === 'poison') playCue('poison');
      await sleep(170);
    } else if (event.type === 'death') {
      playCue('death');
      const { px, py } = tileCenter(event.unit.x, event.unit.y);
      game.ghosts.push({ classId: event.unit.classId, px, py: py + BOARD.tile * 0.38, side: event.unit.side, life: 1 });
      floaterAt(event.unit, 'DOWN!', '#ff9d8a', 22);
      announce(`${event.unit.name} is down.`);
      await sleep(320);
    }
  }
}

// ---------------------------------------------------------------- flow

function startCampaign(difficultyId) {
  game.difficulty = difficultyId;
  game.mapIndex = 0;
  game.mapsCleared = 0;
  game.campaignStats = { damageDealt: 0, damageTaken: 0, healing: 0, roundsPlayed: 0 };
  startMap(0, null);
}

function startMap(mapIndex, carried) {
  game.mapIndex = mapIndex;
  game.carriedAtStart = carried;
  game.state = createBattle(mapIndex, game.difficulty, baseSeed + mapIndex * 7919, carried);
  game.screen = 'battle';
  game.selected = null;
  game.cardUnit = null;
  game.reachable = null;
  game.skillMode = false;
  game.pendingTarget = null;
  game.undo = null;
  game.busy = false;
  showBanner(game.state.map.name, game.state.map.objective);
  playCue('turn');
  announce(`${game.state.map.name}. ${game.state.map.objective}`);
}

function foldStats() {
  const s = game.state.stats;
  game.campaignStats.damageDealt += s.damageDealt;
  game.campaignStats.damageTaken += s.damageTaken;
  game.campaignStats.healing += s.healing;
  game.campaignStats.roundsPlayed += game.state.round;
}

async function afterAction() {
  game.selected = null;
  game.reachable = null;
  game.skillMode = false;
  game.pendingTarget = null;
  game.undo = null;
  const outcome = checkOutcome(game.state);
  if (outcome) {
    await sleep(420);
    foldStats();
    if (outcome === 'victory') {
      game.mapsCleared = game.mapIndex + 1;
      game.screen = game.mapIndex >= MAPS.length - 1 ? 'victory' : 'mapclear';
      playCue('victory');
      announce(game.screen === 'victory' ? 'Victory! The lantern stays lit.' : 'Map cleared!');
    } else {
      game.screen = 'defeat';
      playCue('defeat');
      announce('Defeat. The lantern falls.');
    }
    return;
  }
  const next = livingUnits(game.state, 'player').find((u) => !u.acted);
  if (!next) await endPlayerPhase();
  else selectUnit(next); // keep the phase flowing: hand over to the next ready warden
}

function selectUnit(unit) {
  game.selected = unit;
  game.cardUnit = unit;
  game.skillMode = false;
  game.pendingTarget = null;
  game.reachable = unit && !unit.moved && !unit.acted ? reachableTiles(game.state, unit) : null;
  if (unit) {
    game.cursor = { x: unit.x, y: unit.y };
    playCue('select');
  }
}

async function moveSelectedTo(x, y) {
  const unit = game.selected;
  const path = pathTo(game.reachable, x, y);
  game.undo = { unit, x: unit.x, y: unit.y };
  game.busy = true;
  unit.x = x;
  unit.y = y;
  unit.moved = true;
  game.reachable = null;
  game.pendingTarget = null;
  await animateMove(unit, path);
  game.busy = false;
  game.cursor = { x, y };
  // Stepping into the channel makes a splash.
  if (game.state.map.grid[y][x] === '~') playCue('splash');
}

async function confirmPending() {
  const { unit: target, kind } = game.pendingTarget;
  const attacker = game.selected;
  game.busy = true;
  game.pendingTarget = null;
  game.skillMode = false;
  playCue('confirm');
  const events = kind === 'skill'
    ? resolveSkill(game.state, attacker, target)
    : resolveAttack(game.state, attacker, target);
  await playEvents(events);
  game.busy = false;
  await afterAction();
}

async function useSelfSkill() {
  const unit = game.selected;
  game.busy = true;
  const events = resolveSkill(game.state, unit, null);
  await playEvents(events);
  game.busy = false;
  await afterAction();
}

async function guardOrWait(guarding) {
  const unit = game.selected;
  if (!unit) return;
  if (guarding) {
    unit.statuses.guard = { turns: 1, amount: 0 };
    addLog(game.state, `${unit.name} guards (+3 defence until next phase).`, 'info');
    floaterAt(unit, 'GUARDING', '#e8e3d5', 15);
    playCue('shield');
  } else {
    addLog(game.state, `${unit.name} waits.`, 'info');
  }
  unit.acted = true;
  await afterAction();
}

async function endPlayerPhase() {
  if (game.state.phase !== 'player' || game.busy) return;
  game.busy = true;
  game.selected = null;
  game.reachable = null;
  game.pendingTarget = null;
  game.skillMode = false;
  game.state.phase = 'enemy';
  showBanner('RAIDER PHASE', 'The wreckers answer…');
  playCue('enemyTurn');
  announce('Raider phase.');
  await sleep(650);
  await playEvents(beginPhase(game.state, 'enemy'));
  for (const unit of turnOrder(game.state)) {
    if (game.state.outcome) break;
    if (unit.side !== 'enemy' || !unit.alive || unit.acted) continue;
    game.cardUnit = unit;
    const plan = planEnemyActivation(game.state, unit);
    if (plan.path && plan.path.length > 1) {
      const path = plan.path;
      unit.x = plan.destX;
      unit.y = plan.destY;
      unit.moved = true;
      await animateMove(unit, path);
    }
    if (plan.action === 'attack' && plan.target.alive) {
      await playEvents(resolveAttack(game.state, unit, plan.target));
    } else if (plan.action === 'skill') {
      await playEvents(resolveSkill(game.state, unit, plan.target));
    } else {
      unit.acted = true;
      addLog(game.state, `${unit.name} advances through the shoal.`, 'info');
      await sleep(160);
    }
    checkOutcome(game.state);
    await sleep(120);
  }
  game.busy = false;
  if (game.state.outcome) {
    await afterAction();
    return;
  }
  game.state.round += 1;
  game.state.phase = 'player';
  showBanner(`ROUND ${game.state.round} — YOUR PHASE`, 'Move and act with each warden. E ends the phase.');
  playCue('turn');
  announce(`Round ${game.state.round}. Your phase.`);
  game.busy = true;
  await playEvents(beginPhase(game.state, 'player'));
  game.busy = false;
  if (game.state.outcome) await afterAction();
}

// ---------------------------------------------------------------- buttons

function buildButtons() {
  const buttons = [];
  const cx = STAGE_W / 2;
  if (game.screen === 'title') {
    DIFFICULTIES.forEach((difficulty, i) => {
      buttons.push({
        id: `difficulty-${difficulty.id}`, zone: 'title',
        x: cx - 480 + i * 330, y: 636, w: 300, h: 92,
        label: `${i + 1}. ${difficulty.name}`, sub: difficulty.blurb,
        primary: difficulty.id === 'standard', size: 20,
      });
    });
    return buttons;
  }
  if (game.screen === 'paused') {
    const labels = [['resume', '▶ Resume'], ['restart', '↻ Restart this map'], ['mute', isMuted() ? '🔇 Unmute (M)' : '🔊 Mute (M)'], ['quit', '⚓ Quit to title']];
    labels.forEach(([id, label], i) => {
      buttons.push({ id, zone: 'pause', x: cx - 170, y: 596 + i * 58, w: 340, h: 48, label, primary: id === 'resume' });
    });
    return buttons;
  }
  if (game.screen === 'mapclear' || game.screen === 'victory' || game.screen === 'defeat') {
    const primary = game.screen === 'mapclear'
      ? ['next-map', `▶ Sail to ${MAPS[game.mapIndex + 1].name.split('—')[1].trim()}`]
      : ['play-again', '↻ Play again'];
    buttons.push({ id: primary[0], zone: 'end', x: cx - 320, y: 736, w: 310, h: 56, label: primary[1], primary: true, size: 18 });
    buttons.push({ id: 'quit', zone: 'end', x: cx + 10, y: 736, w: 310, h: 56, label: '⚓ Title screen', size: 18 });
    return buttons;
  }
  // Battle: two rows pinned to the panel's foot.
  const bx = PANEL.x + 16;
  const bw = (PANEL.w - 32 - 16) / 3;
  const row1 = PANEL.y + PANEL.h - 100;
  const row2 = row1 + 50;
  const unit = game.selected;
  const skill = unit && unit.skill ? SKILLS[unit.skill] : null;
  const skillReady = Boolean(unit && skill && unit.cooldown === 0 && !unit.acted);
  buttons.push({
    id: 'skill', zone: 'panel', x: bx, y: row1, w: bw, h: 42,
    label: skill ? `✦ ${skill.name.split(' ')[0]}${unit.cooldown ? ` (${unit.cooldown})` : ''}` : '✦ Skill',
    enabled: skillReady && !game.busy, primary: game.skillMode, size: 14,
  });
  buttons.push({
    id: 'guard', zone: 'panel', x: bx + bw + 8, y: row1, w: bw, h: 42,
    label: '🛡 Guard', enabled: Boolean(unit && !unit.acted && !game.busy), size: 14,
  });
  buttons.push({
    id: 'wait', zone: 'panel', x: bx + (bw + 8) * 2, y: row1, w: bw, h: 42,
    label: '⏳ Wait', enabled: Boolean(unit && !unit.acted && !game.busy), size: 14,
  });
  if (game.pendingTarget) {
    buttons.push({
      id: 'confirm', zone: 'panel', x: bx, y: row2, w: bw * 2 + 8, h: 42,
      label: game.pendingTarget.kind === 'skill' ? '✦ Confirm skill' : '⚔ Confirm strike',
      enabled: !game.busy, primary: true, size: 16,
    });
    buttons.push({
      id: 'cancel', zone: 'panel', x: bx + (bw + 8) * 2, y: row2, w: bw, h: 42,
      label: '✕ Cancel', enabled: !game.busy, size: 14,
    });
  } else {
    buttons.push({
      id: 'undo', zone: 'panel', x: bx, y: row2, w: bw, h: 42,
      label: '↩ Undo move', enabled: Boolean(game.undo && unit && !unit.acted && !game.busy), size: 14,
    });
    buttons.push({
      id: 'end-turn', zone: 'panel', x: bx + bw + 8, y: row2, w: bw * 2 + 8, h: 42,
      label: '▶ END TURN  (E)', enabled: game.state.phase === 'player' && !game.busy, primary: true, size: 16,
    });
  }
  return buttons;
}

function handleButton(id) {
  unlockAudio();
  if (id.startsWith('difficulty-')) {
    startCampaign(id.slice('difficulty-'.length));
    return;
  }
  switch (id) {
    case 'resume': game.screen = 'battle'; break;
    case 'restart': startMap(game.mapIndex, game.carriedAtStart); break;
    case 'mute': toggleMute(); break;
    case 'quit': game.screen = 'title'; game.state = createBattle(0, game.difficulty, baseSeed); break;
    case 'next-map': startMap(game.mapIndex + 1, carriedHp(game.state)); break;
    case 'play-again': startCampaign(game.difficulty); break;
    case 'skill': {
      const unit = game.selected;
      if (!unit || !unit.skill) return;
      if (SKILLS[unit.skill].target === 'self') useSelfSkill();
      else {
        game.skillMode = !game.skillMode;
        game.pendingTarget = null;
        playCue('select');
      }
      break;
    }
    case 'guard': guardOrWait(true); break;
    case 'wait': guardOrWait(false); break;
    case 'confirm': if (game.pendingTarget) confirmPending(); break;
    case 'cancel': game.pendingTarget = null; game.skillMode = false; break;
    case 'undo': {
      const { unit, x, y } = game.undo;
      unit.x = x;
      unit.y = y;
      unit.moved = false;
      game.undo = null;
      selectUnit(unit);
      playCue('select');
      break;
    }
    case 'end-turn': endPlayerPhase(); break;
    default: break;
  }
}

// ---------------------------------------------------------------- input

function clickTile(x, y) {
  if (game.screen !== 'battle' || game.busy || game.state.phase !== 'player') return;
  unlockAudio();
  const clicked = unitAt(game.state, x, y);
  const selected = game.selected;

  // Second click on the forecast target confirms the strike.
  if (game.pendingTarget && clicked === game.pendingTarget.unit) {
    confirmPending();
    return;
  }
  if (selected && !selected.acted) {
    if (game.skillMode) {
      const targets = skillTargets(game.state, selected);
      if (clicked && targets.includes(clicked)) {
        game.pendingTarget = { unit: clicked, kind: 'skill' };
        game.cardUnit = clicked;
        playCue('select');
        return;
      }
    } else if (clicked && clicked.side === 'enemy'
        && canAttackFrom(game.state, selected, selected.x, selected.y, clicked)) {
      game.pendingTarget = { unit: clicked, kind: 'attack' };
      game.cardUnit = clicked;
      playCue('select');
      return;
    }
  }
  if (clicked && clicked.side === 'player' && !clicked.acted) {
    if (selected && selected.moved && !selected.acted && clicked !== selected) {
      playCue('error');
      announce(`${selected.name} has moved — act, wait, or undo the move first.`);
      return;
    }
    selectUnit(clicked);
    return;
  }
  if (selected && !selected.moved && !selected.acted && game.reachable
      && game.reachable.has(key(x, y)) && !(x === selected.x && y === selected.y)) {
    moveSelectedTo(x, y);
    return;
  }
  if (clicked) {
    game.cardUnit = clicked;
    if (!selected || !selected.moved) selectUnit(null), game.cardUnit = clicked;
    return;
  }
  if (selected && !selected.moved) selectUnit(null);
}

function stagePoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / STAGE_W, rect.height / STAGE_H);
  const ox = (rect.width - STAGE_W * scale) / 2;
  const oy = (rect.height - STAGE_H * scale) / 2;
  return {
    px: (event.clientX - rect.left - ox) / scale,
    py: (event.clientY - rect.top - oy) / scale,
  };
}

canvas.addEventListener('pointermove', (event) => {
  const { px, py } = stagePoint(event);
  game.hoverTile = tileAtPixel(px, py);
  if (game.hoverTile && game.screen === 'battle') {
    game.cursor = game.hoverTile;
    game.cursorActive = false;
    const hovered = unitAt(game.state, game.hoverTile.x, game.hoverTile.y);
    if (hovered && !game.pendingTarget) game.cardUnit = hovered;
    else if (game.selected && !game.pendingTarget) game.cardUnit = game.selected;
  }
  const button = buildButtons().find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
  game.hoverButton = button ? button.id : null;
  canvas.style.cursor = button ? 'pointer' : 'default';
});

canvas.addEventListener('pointerdown', (event) => {
  unlockAudio();
  const { px, py } = stagePoint(event);
  const button = buildButtons().find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
  if (button) {
    if (button.enabled === false) playCue('error');
    else handleButton(button.id);
    return;
  }
  const tile = tileAtPixel(px, py);
  if (tile) clickTile(tile.x, tile.y);
});

window.addEventListener('keydown', (event) => {
  const k = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k) || k === 'tab') event.preventDefault();
  unlockAudio();
  if (game.screen === 'title') {
    const index = ['1', '2', '3'].indexOf(k);
    if (index >= 0) startCampaign(DIFFICULTIES[index].id);
    else if (k === 'enter') startCampaign('standard');
    return;
  }
  if (k === 'm') { toggleMute(); return; }
  if (game.screen === 'paused') {
    if (k === 'p' || k === 'escape' || k === 'enter') game.screen = 'battle';
    return;
  }
  if (game.screen !== 'battle') {
    if (k === 'enter' || k === 'r') {
      handleButton(game.screen === 'mapclear' ? 'next-map' : 'play-again');
    }
    return;
  }
  if (k === 'p') { game.screen = 'paused'; return; }
  if (game.busy || game.state.phase !== 'player') return;
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k]) {
    game.cursor = {
      x: Math.max(0, Math.min(11, game.cursor.x + moves[k][0])),
      y: Math.max(0, Math.min(9, game.cursor.y + moves[k][1])),
    };
    game.cursorActive = true;
    const hovered = unitAt(game.state, game.cursor.x, game.cursor.y);
    if (hovered && !game.pendingTarget) game.cardUnit = hovered;
    return;
  }
  if (k === 'enter') { clickTile(game.cursor.x, game.cursor.y); return; }
  if (k === 'tab') {
    const ready = livingUnits(game.state, 'player').filter((u) => !u.acted);
    if (!ready.length) return;
    const current = ready.indexOf(game.selected);
    selectUnit(ready[(current + 1) % ready.length]);
    return;
  }
  if (k === 'escape') {
    if (game.pendingTarget || game.skillMode) { game.pendingTarget = null; game.skillMode = false; }
    else if (game.undo && game.selected && !game.selected.acted) handleButton('undo');
    else selectUnit(null);
    return;
  }
  if (k === 'e') { endPlayerPhase(); return; }
  if (k === ' ') { if (game.selected) guardOrWait(false); return; }
  if (k === 'g') { if (game.selected) guardOrWait(true); return; }
  if (k === 'f') { handleButton('skill'); }
});

// ---------------------------------------------------------------- view

function buildView() {
  const { state } = game;
  let targetTiles = null;
  let areaTiles = null;
  let forecastInfo = null;
  const selected = game.selected;
  if (selected && !selected.acted && game.screen === 'battle') {
    if (game.skillMode && selected.skill) {
      const heal = SKILLS[selected.skill].target === 'ally';
      targetTiles = skillTargets(state, selected).map((u) => ({ x: u.x, y: u.y, kind: heal ? 'heal' : 'skill' }));
    } else {
      targetTiles = livingUnits(state, 'enemy')
        .filter((u) => canAttackFrom(state, selected, selected.x, selected.y, u))
        .map((u) => ({ x: u.x, y: u.y, kind: 'attack' }));
    }
  }
  const focus = game.pendingTarget
    || (selected && game.hoverTile && !game.busy
      ? (() => {
        const hovered = unitAt(state, game.hoverTile.x, game.hoverTile.y);
        if (!hovered || hovered === selected) return null;
        if (game.skillMode && skillTargets(state, selected).includes(hovered)) return { unit: hovered, kind: 'skill' };
        if (!game.skillMode && hovered.side === 'enemy'
            && canAttackFrom(state, selected, selected.x, selected.y, hovered)) return { unit: hovered, kind: 'attack' };
        return null;
      })()
      : null);
  if (selected && focus) {
    if (focus.kind === 'skill' && SKILLS[selected.skill].target === 'ally') {
      forecastInfo = {
        attacker: selected, defender: focus.unit, skillName: SKILLS[selected.skill].name,
        healAmount: Math.min(15, focus.unit.maxHp - focus.unit.hp), fc: null,
      };
    } else {
      forecastInfo = {
        attacker: selected, defender: focus.unit,
        skillName: focus.kind === 'skill' ? SKILLS[selected.skill].name : null,
        fc: forecast(state, selected, focus.unit, { skillId: focus.kind === 'skill' ? selected.skill : null }),
      };
      if (focus.kind === 'skill' && selected.skill === 'tempest') {
        areaTiles = livingUnits(state, 'enemy')
          .filter((u) => manhattan(u.x, u.y, focus.unit.x, focus.unit.y) <= 1)
          .map((u) => ({ x: u.x, y: u.y }));
      }
    }
  }
  let path = null;
  if (selected && !selected.moved && game.reachable && game.hoverTile
      && game.reachable.has(key(game.hoverTile.x, game.hoverTile.y))) {
    path = pathTo(game.reachable, game.hoverTile.x, game.hoverTile.y);
  }
  return {
    screen: game.screen,
    state,
    time: game.time,
    selected,
    cardUnit: game.cardUnit || selected,
    reachable: game.reachable,
    targetTiles,
    areaTiles,
    path,
    cursor: game.screen === 'battle' ? (game.cursorActive ? game.cursor : game.hoverTile) : null,
    forecastInfo,
    buttons: buildButtons(),
    hoverButton: game.hoverButton,
    banner: game.banner,
    floaters: game.floaters,
    projectiles: game.projectiles,
    bolts: game.bolts,
    ghosts: game.ghosts,
    unitAnim: game.unitAnim,
    shake: game.shake,
    hoverTerrain: game.hoverTile && game.screen === 'battle'
      ? (() => { const t = game.state.map.grid[game.hoverTile.y][game.hoverTile.x]; return t; })()
      : null,
    campaignStats: game.campaignStats,
    mapsCleared: game.mapsCleared,
  };
}

// ---------------------------------------------------------------- loop

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

let lastTime = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!game.shotMode) game.time += dt;
  if (game.banner) {
    game.banner.life -= dt;
    if (game.banner.life <= 0) game.banner = null;
  }
  for (const floater of game.floaters) {
    floater.y -= dt * 34;
    floater.life -= dt * 0.85;
  }
  game.floaters = game.floaters.filter((f) => f.life > 0);
  for (const bolt of game.bolts) bolt.life -= dt * 3.2;
  game.bolts = game.bolts.filter((b) => b.life > 0);
  for (const ghost of game.ghosts) ghost.life -= dt * 1.6;
  game.ghosts = game.ghosts.filter((g) => g.life > 0);
  game.shake = Math.max(0, game.shake - dt * 26);

  const scale = Math.min(canvas.width / STAGE_W, canvas.height / STAGE_H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#081826';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale,
    (canvas.width - STAGE_W * scale) / 2, (canvas.height - STAGE_H * scale) / 2);
  drawScene(ctx, buildView());
}

// Screenshot staging (?shot=cover|skills|boss|victory) freezes a real mid-game
// position; normal play starts at the title over a live map-1 board.
const shot = params.get('shot');
if (shot) {
  game.shotMode = true;
  game.time = 4.2;
  stageShot(shot, game, { startMap, selectUnit, addLog });
  let painted = 0;
  const paint = () => {
    frame(performance.now());
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  };
  requestAnimationFrame(paint);
} else {
  requestAnimationFrame(frame);
}

// A small handle for automated play-testing; harmless in normal play.
window.__game = {
  get screen() { return game.screen; },
  get state() { return game.state; },
  get busy() { return game.busy; },
  get selected() { return game.selected; },
  start: (difficulty = 'standard') => startCampaign(difficulty),
  clickTile,
  pressButton: handleButton,
  endTurn: () => endPlayerPhase(),
};
