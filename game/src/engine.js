// Tidewatch rules engine: battle state, movement (Dijkstra over terrain costs),
// combat forecasts and resolution, skills, status effects, and the raider AI.
// Pure logic with a seeded RNG — rendering and input live elsewhere, and every
// action returns a list of events the UI animates and writes to the battle log.

import { CLASSES, COLS, DIFFICULTIES, MAPS, PLAYER_ORDER, ROWS, SKILLS, TERRAIN } from './data.js';

/** Deterministic RNG (mulberry32) so ?seed= replays and screenshots are stable. */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const key = (x, y) => `${x},${y}`;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;

let nextUnitId = 1;

function makeUnit(classId, x, y, difficulty, carriedHp) {
  const cls = CLASSES[classId];
  const isEnemy = cls.side === 'enemy';
  const maxHp = Math.round(cls.hp * (isEnemy ? difficulty.enemyHp : 1));
  return {
    id: nextUnitId++,
    classId,
    name: cls.name,
    side: cls.side,
    x, y,
    maxHp,
    hp: carriedHp != null ? Math.min(maxHp, Math.max(1, carriedHp)) : maxHp,
    atk: cls.atk + (isEnemy ? difficulty.enemyAtk : 0),
    def: cls.def,
    spd: cls.spd,
    move: cls.move,
    range: cls.range,
    skill: cls.skill,
    cooldown: 0,
    acted: false,
    moved: false,
    alive: true,
    statuses: {}, // kind -> { turns, amount }
    kills: 0,
    damageDealt: 0,
  };
}

/**
 * Start a battle on map `mapIndex`. `carried` maps player classId -> HP left from
 * the previous map (wardens mend 40% of missing HP between maps, handled by caller).
 */
export function createBattle(mapIndex, difficultyId, seed, carried = null) {
  const map = MAPS[mapIndex];
  const difficulty = DIFFICULTIES.find((d) => d.id === difficultyId) || DIFFICULTIES[1];
  const units = [];
  PLAYER_ORDER.forEach((classId, i) => {
    const [x, y] = map.players[i];
    units.push(makeUnit(classId, x, y, difficulty, carried ? carried[classId] : null));
  });
  for (const [classId, x, y] of map.enemies) units.push(makeUnit(classId, x, y, difficulty, null));
  return {
    mapIndex,
    map,
    difficulty,
    rng: createRng(seed),
    units,
    round: 1,
    phase: 'player', // 'player' | 'enemy' | 'over'
    outcome: null, // 'victory' | 'defeat'
    log: [{ text: map.intro, kind: 'story' }],
    stats: { damageDealt: 0, damageTaken: 0, healing: 0, roundsPlayed: 0 },
  };
}

export function terrainAt(state, x, y) {
  return TERRAIN[state.map.grid[y][x]];
}

export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

export function livingUnits(state, side) {
  return state.units.filter((u) => u.alive && (side == null || u.side === side));
}

/** Initiative order for the turn strip: fastest first, players win ties. */
export function turnOrder(state) {
  return livingUnits(state).slice().sort((a, b) =>
    b.spd - a.spd || (a.side === b.side ? a.id - b.id : a.side === 'player' ? -1 : 1));
}

export function effectiveMove(unit) {
  let move = unit.move;
  if (unit.statuses.haste) move += 2;
  if (unit.statuses.slow) move -= 2;
  return Math.max(1, move);
}

function enterCost(state, unit, x, y) {
  const terrain = terrainAt(state, x, y);
  if (terrain.water && CLASSES[unit.classId].wades) return 3;
  return terrain.moveCost;
}

/**
 * Dijkstra flood from the unit's tile: returns a Map of "x,y" -> { cost, parent }
 * for every tile it can end its move on (allies may be passed through, enemies
 * block, nobody may stop on an occupied tile). The start tile is included.
 */
export function reachableTiles(state, unit) {
  const budget = effectiveMove(unit);
  const best = new Map([[key(unit.x, unit.y), { cost: 0, parent: null }]]);
  const frontier = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost);
    const cur = frontier.shift();
    if (cur.cost > best.get(key(cur.x, cur.y)).cost) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const step = enterCost(state, unit, nx, ny);
      if (!Number.isFinite(step)) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue; // enemies block the path
      const cost = cur.cost + step;
      if (cost > budget) continue;
      const k = key(nx, ny);
      if (!best.has(k) || cost < best.get(k).cost) {
        best.set(k, { cost, parent: key(cur.x, cur.y) });
        frontier.push({ x: nx, y: ny, cost });
      }
    }
  }
  // Cannot stop on an occupied tile (other than its own start).
  for (const k of [...best.keys()]) {
    const [x, y] = k.split(',').map(Number);
    const occupant = unitAt(state, x, y);
    if (occupant && occupant !== unit) best.delete(k);
  }
  return best;
}

/** Reconstruct the tile-by-tile path from a reachableTiles result. */
export function pathTo(reachable, x, y) {
  const path = [];
  let k = key(x, y);
  while (k) {
    const [px, py] = k.split(',').map(Number);
    path.unshift({ x: px, y: py });
    k = reachable.get(k)?.parent;
  }
  return path;
}

/** Tiles a unit could attack from (fx, fy): its weapon range, +1 max from high rock. */
export function attackRangeFrom(state, unit, fx, fy) {
  const [min, max] = unit.range;
  const bonus = terrainAt(state, fx, fy).high && max > 1 ? 1 : 0;
  return [min, max + bonus];
}

export function canAttackFrom(state, unit, fx, fy, target) {
  const [min, max] = attackRangeFrom(state, unit, fx, fy);
  const d = manhattan(fx, fy, target.x, target.y);
  return d >= min && d <= max;
}

/** Enemies the unit could attack if it stood on (fx, fy). */
export function targetsFrom(state, unit, fx, fy) {
  return livingUnits(state, unit.side === 'player' ? 'enemy' : 'player')
    .filter((t) => canAttackFrom(state, unit, fx, fy, t));
}

function defenceOf(state, unit) {
  let def = unit.def + terrainAt(state, unit.x, unit.y).defence;
  if (unit.statuses.guard) def += 3;
  return def;
}

/**
 * The forecast both sides see before committing: hit chance with every modifier
 * spelled out, damage, crit chance, and the counter-attack if one is coming.
 * `options`: { fromX, fromY, skillId } for attacking after a move or with a skill.
 */
export function forecast(state, attacker, defender, options = {}) {
  const fx = options.fromX ?? attacker.x;
  const fy = options.fromY ?? attacker.y;
  const skill = options.skillId ? SKILLS[options.skillId] : null;
  const notes = [];
  let hit = 78 + (attacker.spd - defender.spd) * 3;
  if (terrainAt(state, fx, fy).high) { hit += 12; notes.push('high ground +12'); }
  const cover = terrainAt(state, defender.x, defender.y).cover;
  if (cover && options.skillId !== 'pierce') { hit -= cover; notes.push(`kelp cover -${cover}`); }
  if (cover && options.skillId === 'pierce') notes.push('pierces kelp cover');
  if (attacker.statuses.blind) { hit -= 28; notes.push('blinded -28'); }
  if (options.skillId === 'tempest') { hit = 100; notes.push('lightning never misses'); }
  hit = Math.max(15, Math.min(100, hit));

  let atk = attacker.atk;
  if (options.skillId === 'pierce') atk += 3;
  if (options.skillId === 'venom') atk = 6 + Math.floor(attacker.atk / 3);
  let def = defenceOf(state, defender);
  if (terrainAt(state, defender.x, defender.y).defence < 0) notes.push('target in tide mud -1 def');
  if (defender.statuses.guard) notes.push('target guarding +3 def');
  if (terrainAt(state, defender.x, defender.y).defence > 0) notes.push('terrain +1 def');
  if (options.skillId === 'pierce') def = Math.floor(def / 2);
  let damage = Math.max(1, atk - def);
  if (options.skillId === 'tempest') damage = Math.max(1, Math.round(damage * 0.75));
  const crit = options.skillId === 'tempest' ? 0
    : Math.max(0, Math.min(35, 6 + (attacker.spd - defender.spd) * 2));

  let counter = null;
  const counterable = !skill && defender.alive && !defender.statuses.stun
    && canAttackFrom(state, defender, defender.x, defender.y, { x: fx, y: fy });
  if (counterable) {
    const c = forecastRaw(state, defender, attacker, defender.x, defender.y, fx, fy);
    counter = { ...c, lethal: damage >= defender.hp + shieldOf(defender) };
  }
  return {
    hit, damage, crit, notes, counter,
    lethal: damage >= defender.hp + shieldOf(defender),
    // A crit deals 1.6x damage (see resolveAttack), so it adds 60% of the
    // base hit, not a full second hit: weight the expectation accordingly.
    // The AI ranks plans by this number, so overstating crits skewed it
    // toward fast-but-weak attackers over reliable heavy ones.
    expected: (hit / 100) * damage * (1 + 0.6 * (crit / 100)),
  };
}

function forecastRaw(state, attacker, defender, fx, fy, tx, ty) {
  let hit = 78 + (attacker.spd - defender.spd) * 3;
  if (terrainAt(state, fx, fy).high) hit += 12;
  hit -= terrainAt(state, tx, ty).cover;
  if (attacker.statuses.blind) hit -= 28;
  hit = Math.max(15, Math.min(100, hit));
  const damage = Math.max(1, attacker.atk - (defender.def + terrainAt(state, tx, ty).defence
    + (defender.statuses.guard ? 3 : 0)));
  return { hit, damage, crit: Math.max(0, Math.min(35, 6 + (attacker.spd - defender.spd) * 2)) };
}

export function shieldOf(unit) {
  return unit.statuses.shield ? unit.statuses.shield.amount : 0;
}

function log(state, text, kind = 'info') {
  state.log.push({ text, kind });
  if (state.log.length > 80) state.log.splice(0, state.log.length - 80);
}

export function addLog(state, text, kind) {
  log(state, text, kind);
}

/** Apply damage through shields; returns events (hit/death) for the UI. */
function dealDamage(state, source, target, amount, events, label) {
  let remaining = amount;
  const shield = shieldOf(target);
  if (shield > 0) {
    const absorbed = Math.min(shield, remaining);
    target.statuses.shield.amount -= absorbed;
    remaining -= absorbed;
    if (target.statuses.shield.amount <= 0) delete target.statuses.shield;
    events.push({ type: 'shieldHit', unit: target, amount: absorbed });
  }
  target.hp -= remaining;
  if (source) {
    source.damageDealt += amount;
    if (source.side === 'player') state.stats.damageDealt += amount;
    else state.stats.damageTaken += amount;
  }
  events.push({ type: 'damage', unit: target, amount, hpLost: remaining, label });
  if (target.hp <= 0 && target.alive) {
    target.hp = 0;
    target.alive = false;
    if (source) source.kills += 1;
    events.push({ type: 'death', unit: target });
    log(state, `${target.name} is down!`, target.side === 'player' ? 'bad' : 'good');
  }
}

function applyStatus(state, target, kind, turns, amount, events) {
  const existing = target.statuses[kind];
  if (kind === 'shield') {
    target.statuses.shield = { turns: 99, amount: Math.max(amount, shieldOf(target)) };
  } else if (!existing || turns > existing.turns) {
    target.statuses[kind] = { turns, amount };
  }
  events.push({ type: 'status', unit: target, kind });
}

/**
 * Resolve one basic attack (and the counter, if any). Returns animation events.
 * The attacker is marked acted; the caller handles phase flow.
 */
export function resolveAttack(state, attacker, defender, options = {}) {
  const events = [];
  const fc = forecast(state, attacker, defender, options);
  attacker.acted = true;
  events.push({ type: 'attack', attacker, defender, sound: CLASSES[attacker.classId].sound });
  const roll = state.rng() * 100;
  if (roll < fc.hit) {
    const crit = state.rng() * 100 < fc.crit;
    const damage = crit ? Math.round(fc.damage * 1.6) : fc.damage;
    log(state, `${attacker.name} hits ${defender.name} for ${damage}${crit ? ' — CRITICAL!' : ''} (${fc.hit}% to hit).`,
      attacker.side === 'player' ? 'good' : 'bad');
    dealDamage(state, attacker, defender, damage, events, crit ? 'CRIT' : null);
  } else {
    const why = fc.notes.length ? ` (${fc.notes.join(', ')})` : '';
    log(state, `${attacker.name} misses ${defender.name} — rolled ${Math.ceil(roll)} vs ${fc.hit}%${why}.`, 'info');
    events.push({ type: 'miss', unit: defender });
  }
  // Counter-attack: only basic attacks provoke one, and only if the defender stands.
  if (!options.skillId && defender.alive && !defender.statuses.stun
      && canAttackFrom(state, defender, defender.x, defender.y, attacker)) {
    const c = forecastRaw(state, defender, attacker, defender.x, defender.y, attacker.x, attacker.y);
    events.push({ type: 'attack', attacker: defender, defender: attacker, sound: CLASSES[defender.classId].sound, counter: true });
    if (state.rng() * 100 < c.hit) {
      const crit = state.rng() * 100 < c.crit;
      const damage = crit ? Math.round(c.damage * 1.6) : c.damage;
      log(state, `${defender.name} counters ${attacker.name} for ${damage}${crit ? ' — CRITICAL!' : ''}.`,
        defender.side === 'player' ? 'good' : 'bad');
      dealDamage(state, defender, attacker, damage, events, crit ? 'CRIT' : null);
    } else {
      log(state, `${defender.name}'s counter misses ${attacker.name} (${c.hit}% to hit).`, 'info');
      events.push({ type: 'miss', unit: attacker });
    }
  }
  checkOutcome(state);
  return events;
}

/** Resolve a skill use. `target` is a unit for targeted skills, null for self skills. */
export function resolveSkill(state, unit, target) {
  const skillId = unit.skill;
  const skill = SKILLS[skillId];
  const events = [{ type: 'skill', unit, skillId }];
  unit.acted = true;
  unit.cooldown = skill.cooldown;
  if (skillId === 'aegis') {
    const allies = livingUnits(state, unit.side)
      .filter((u) => manhattan(u.x, u.y, unit.x, unit.y) <= 1);
    for (const ally of allies) applyStatus(state, ally, 'shield', 99, 7, events);
    log(state, `${unit.name} raises an aegis over ${allies.length} warden${allies.length > 1 ? 's' : ''} (shield 7).`, 'good');
  } else if (skillId === 'mend') {
    const healed = Math.min(15, target.maxHp - target.hp);
    target.hp += healed;
    state.stats.healing += healed;
    applyStatus(state, target, 'haste', 2, 0, events);
    events.push({ type: 'heal', unit: target, amount: healed });
    log(state, `${unit.name} mends ${target.name} for ${healed} HP and hastens them.`, 'good');
  } else if (skillId === 'tempest') {
    const victims = livingUnits(state, 'enemy')
      .filter((u) => manhattan(u.x, u.y, target.x, target.y) <= 1);
    log(state, `${unit.name} calls a chain tempest onto ${victims.length} raider${victims.length > 1 ? 's' : ''}!`, 'good');
    for (const victim of victims) {
      const fc = forecast(state, unit, victim, { skillId });
      events.push({ type: 'lightning', unit: victim });
      dealDamage(state, unit, victim, fc.damage, events, null);
    }
  } else if (skillId === 'venom') {
    const fc = forecast(state, unit, target, { skillId });
    if (state.rng() * 100 < fc.hit) {
      log(state, `${unit.name}'s venom dart bites ${target.name} for ${fc.damage} — poisoned!`, 'good');
      dealDamage(state, unit, target, fc.damage, events, 'VENOM');
      if (target.alive) applyStatus(state, target, 'poison', 3, 4, events);
    } else {
      log(state, `${unit.name}'s venom dart misses ${target.name} (${fc.hit}% to hit).`, 'info');
      events.push({ type: 'miss', unit: target });
    }
  } else if (skillId === 'pierce') {
    events.push(...resolveAttack(state, unit, target, { skillId }));
    unit.acted = true;
    return events;
  } else if (skillId === 'hex') {
    applyStatus(state, target, 'blind', 3, 0, events);
    applyStatus(state, target, 'slow', 3, 0, events);
    log(state, `${unit.name} hexes ${target.name}: blinded and slowed by fog.`, 'bad');
  } else if (skillId === 'toll') {
    const victims = livingUnits(state, 'player')
      .filter((u) => manhattan(u.x, u.y, unit.x, unit.y) <= 2);
    log(state, `The Drowned Bell tolls over ${victims.length} warden${victims.length === 1 ? '' : 's'}!`, 'bad');
    for (const victim of victims) {
      dealDamage(state, unit, victim, 7, events, 'TOLL');
      if (victim.alive && state.rng() < 0.45) {
        applyStatus(state, victim, 'stun', 1, 0, events);
        log(state, `${victim.name} is stunned by the toll!`, 'bad');
      }
    }
  }
  checkOutcome(state);
  return events;
}

/** Tiles a skill can target from where the unit stands (for highlighting). */
export function skillTargets(state, unit) {
  const skill = SKILLS[unit.skill];
  if (!skill || skill.target === 'self') return [];
  const [min, max] = skill.range;
  const bonus = terrainAt(state, unit.x, unit.y).high && max > 1 ? 1 : 0;
  const pool = skill.target === 'ally'
    ? livingUnits(state, unit.side).filter((u) => u !== unit)
    : livingUnits(state, unit.side === 'player' ? 'enemy' : 'player');
  return pool.filter((t) => {
    const d = manhattan(unit.x, unit.y, t.x, t.y);
    return d >= min && d <= max + bonus;
  });
}

export function checkOutcome(state) {
  if (state.outcome) return state.outcome;
  if (livingUnits(state, 'enemy').length === 0) state.outcome = 'victory';
  else if (livingUnits(state, 'player').length === 0) state.outcome = 'defeat';
  if (state.outcome) state.phase = 'over';
  return state.outcome;
}

/**
 * Start-of-phase upkeep for one side: poison ticks, stuns consume the activation,
 * cooldowns and timed statuses count down, the Lantern mends adjacent wardens.
 * Returns events; units that must skip are marked acted.
 */
export function beginPhase(state, side) {
  const events = [];
  for (const unit of livingUnits(state, side)) {
    unit.acted = false;
    unit.moved = false;
    if (unit.cooldown > 0) unit.cooldown -= 1;
    if (unit.statuses.poison) {
      log(state, `Poison gnaws ${unit.name} for ${unit.statuses.poison.amount}.`, side === 'player' ? 'bad' : 'good');
      dealDamage(state, null, unit, unit.statuses.poison.amount, events, 'POISON');
    }
    if (!unit.alive) continue;
    if (unit.statuses.stun) {
      unit.acted = true;
      log(state, `${unit.name} is stunned and loses the activation.`, side === 'player' ? 'bad' : 'good');
      events.push({ type: 'status', unit, kind: 'stun' });
    }
    if (side === 'player') {
      const nearLantern = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .some(([dx, dy]) => inBounds(unit.x + dx, unit.y + dy)
          && state.map.grid[unit.y + dy][unit.x + dx] === 'L');
      if (nearLantern && unit.hp < unit.maxHp) {
        const healed = Math.min(3, unit.maxHp - unit.hp);
        unit.hp += healed;
        state.stats.healing += healed;
        events.push({ type: 'heal', unit, amount: healed });
        log(state, `The Lantern's light mends ${unit.name} for ${healed} HP.`, 'good');
      }
    }
    for (const kind of Object.keys(unit.statuses)) {
      if (kind === 'shield') continue;
      unit.statuses[kind].turns -= 1;
      if (unit.statuses[kind].turns <= 0) delete unit.statuses[kind];
    }
  }
  checkOutcome(state);
  return events;
}

/**
 * Raider AI: pick the (destination, action) pair with the best expected value.
 * Values damage dealt and kills, fears counters and standing in the open,
 * prefers kelp cover and high rock, keeps ranged units at range, and uses
 * skills when they pay. Falls back to advancing toward the nearest warden.
 */
export function planEnemyActivation(state, unit) {
  const reachable = reachableTiles(state, unit);
  const foes = livingUnits(state, 'player');
  let best = null;

  const consider = (score, plan) => {
    if (!best || score > best.score) best = { score, ...plan };
  };

  for (const k of reachable.keys()) {
    const [x, y] = k.split(',').map(Number);
    const terrain = terrainAt(state, x, y);
    let groundScore = terrain.cover * 0.06 + terrain.defence * 0.8 + (terrain.high ? 1.2 : 0);
    if (terrain.defence < 0) groundScore -= 1.5;
    // Threat: how many wardens could hit this tile next round (rough, from where they stand).
    let threat = 0;
    for (const foe of foes) {
      const [min, max] = attackRangeFrom(state, foe, foe.x, foe.y);
      const d = manhattan(foe.x, foe.y, x, y);
      if (d >= min && d <= max + foe.move) threat += foe.atk * 0.14;
    }
    groundScore -= threat * (unit.hp < unit.maxHp * 0.4 ? 1.6 : 0.8);
    // Ranged raiders keep their distance: ending beside a warden invites a counter.
    if (unit.range[1] > 1 && foes.some((f) => manhattan(f.x, f.y, x, y) <= 1)) groundScore -= 3.5;

    for (const foe of foes) {
      if (canAttackFrom(state, unit, x, y, foe)) {
        const fc = forecast(state, unit, foe, { fromX: x, fromY: y });
        let score = fc.expected * 1.6 + groundScore;
        if (fc.lethal && fc.hit > 55) score += 14;
        if (foe.classId === 'keeper' || foe.classId === 'stormcaller') score += 2.2; // hunt the fragile
        // Focus fire: a warden already below half health is worth finishing
        // before the Lantern or a mend can undo the work, so raiders pile
        // onto wounded targets instead of spreading damage evenly. The
        // bonus scales with how hurt the target is, capped so it never
        // outweighs a guaranteed kill elsewhere.
        const woundShare = 1 - foe.hp / foe.maxHp;
        if (woundShare > 0.5) score += Math.min(6, (woundShare - 0.5) * 12);
        if (fc.counter && !fc.lethal) score -= (fc.counter.hit / 100) * fc.counter.damage * 0.9;
        consider(score, { destX: x, destY: y, action: 'attack', target: foe });
      }
    }
    if (unit.skill && unit.cooldown === 0) {
      const skill = SKILLS[unit.skill];
      if (skill.target === 'self' && unit.skill === 'toll') {
        const victims = foes.filter((f) => manhattan(f.x, f.y, x, y) <= 2);
        if (victims.length >= 2) consider(victims.length * 9 + groundScore, { destX: x, destY: y, action: 'skill', target: null });
      } else if (skill.target === 'enemy') {
        const [min, max] = skill.range;
        for (const foe of foes) {
          const d = manhattan(x, y, foe.x, foe.y);
          if (d >= min && d <= max && !foe.statuses.blind) {
            consider(11 + groundScore, { destX: x, destY: y, action: 'skill', target: foe });
          }
        }
      }
    }
  }
  if (best && best.score > 1) {
    best.path = pathTo(reachable, best.destX, best.destY);
    return best;
  }
  // No profitable attack: advance toward the nearest warden, favouring good ground.
  let advance = null;
  for (const k of reachable.keys()) {
    const [x, y] = k.split(',').map(Number);
    const nearest = Math.min(...foes.map((f) => manhattan(x, y, f.x, f.y)));
    const terrain = terrainAt(state, x, y);
    const score = -nearest * 2 + terrain.cover * 0.05 + (terrain.high ? 1 : 0);
    if (!advance || score > advance.score) advance = { score, destX: x, destY: y, action: 'wait', target: null };
  }
  advance.path = pathTo(reachable, advance.destX, advance.destY);
  return advance;
}

/** HP the wardens carry into the next map: current plus 40% of what is missing. */
export function carriedHp(state) {
  const carried = {};
  for (const unit of state.units) {
    if (unit.side !== 'player') continue;
    carried[unit.classId] = unit.alive
      ? Math.round(unit.hp + (unit.maxHp - unit.hp) * 0.4)
      : Math.round(unit.maxHp * 0.5); // a fallen warden is hauled back at half strength
  }
  return carried;
}
