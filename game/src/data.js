// Tidewatch: Lantern Shoal — all static game data: terrain, unit classes, skills,
// the three maps of the campaign, and difficulty tuning. Rules live in engine.js;
// this file only describes what exists, never what happens.

export const COLS = 12;
export const ROWS = 10;

/** Terrain kinds keyed by the character used in map strings. */
export const TERRAIN = {
  '.': { name: 'Shoal sand', moveCost: 1, cover: 0, defence: 0, blurb: 'Open ground. No bonus.' },
  k: { name: 'Kelp thicket', moveCost: 2, cover: 22, defence: 1, blurb: 'Cover: attackers suffer -22% hit, +1 defence. Costs 2 to enter.' },
  r: { name: 'Lantern rock', moveCost: 2, cover: 0, defence: 1, high: true, blurb: 'High ground: +12% hit and +1 range for ranged attacks. Costs 2 to enter.' },
  m: { name: 'Tide mud', moveCost: 2, cover: 0, defence: -1, blurb: 'Sucking mud: costs 2 to enter and -1 defence while standing in it.' },
  '~': { name: 'Deep channel', moveCost: Infinity, cover: 0, defence: 0, water: true, blurb: 'Deep water. Only the Skiff Runner can wade it (cost 3).' },
  '=': { name: 'Causeway planks', moveCost: 1, cover: 0, defence: 0, bridge: true, blurb: 'A plank bridge over the channel. No bonus — and no cover.' },
  L: { name: 'The Lantern', moveCost: Infinity, cover: 0, defence: 0, blurb: 'The great harbour lantern. Wardens beside it mend 3 HP each round.' },
};

/**
 * Unit classes. range is [min, max] in Manhattan tiles; weapon is the basic attack's
 * name and sound; skill names the entry in SKILLS the class can use on cooldown.
 */
export const CLASSES = {
  warden: {
    name: 'Breakwater Warden', side: 'player', hp: 38, atk: 12, def: 5, spd: 5, move: 4,
    range: [1, 1], weapon: 'Tidehook blade', sound: 'sword', skill: 'aegis',
    colour: '#f2b04e', cloak: '#8a4b2a', role: 'Melee anchor',
    blurb: 'A harbour guard in a brass-rimmed coat. Holds the causeway and shields neighbours.',
  },
  harpooner: {
    name: 'Harpooner', side: 'player', hp: 28, atk: 13, def: 3, spd: 7, move: 4,
    range: [2, 3], weapon: 'Gull harpoon', sound: 'harpoon', skill: 'pierce',
    colour: '#57c7d4', cloak: '#1f5f6e', role: 'Ranged striker',
    blurb: 'Throws from two or three tiles out — useless point-blank. Loves high rock.',
  },
  keeper: {
    name: 'Lantern Keeper', side: 'player', hp: 27, atk: 9, def: 3, spd: 6, move: 4,
    range: [1, 2], weapon: 'Lantern bolt', sound: 'bolt', skill: 'mend',
    colour: '#ffd977', cloak: '#7a5a1e', role: 'Healer',
    blurb: 'Carries a shard of the great lantern. Mends allies and blinds raiders with light.',
  },
  stormcaller: {
    name: 'Stormcaller', side: 'player', hp: 26, atk: 14, def: 2, spd: 6, move: 4,
    range: [1, 3], weapon: 'Squall spark', sound: 'bolt', skill: 'tempest',
    colour: '#b79ced', cloak: '#463a75', role: 'Area damage',
    blurb: 'Calls the weather down on clustered raiders. Fragile — keep her behind the Warden.',
  },
  runner: {
    name: 'Skiff Runner', side: 'player', hp: 28, atk: 11, def: 3, spd: 9, move: 6,
    range: [1, 1], weapon: 'Eelglass knife', sound: 'sword', skill: 'venom', wades: true,
    colour: '#7fd08a', cloak: '#2c5f3a', role: 'Fast flanker',
    blurb: 'Runs the mudflats and wades deep channels nobody else can cross. Poisons what she cuts.',
  },
  reefclaw: {
    name: 'Reefclaw', side: 'enemy', hp: 22, atk: 9, def: 3, spd: 6, move: 5,
    range: [1, 1], weapon: 'Reef claws', sound: 'sword', skill: null,
    colour: '#e0655a', cloak: '#6e2a24', role: 'Raider melee',
    blurb: 'A crab-helmed wrecker who charges the nearest warden.',
  },
  slinger: {
    name: 'Brine Slinger', side: 'enemy', hp: 18, atk: 9, def: 2, spd: 7, move: 4,
    range: [2, 3], weapon: 'Brine stones', sound: 'harpoon', skill: null,
    colour: '#d98cb3', cloak: '#5e3350', role: 'Raider ranged',
    blurb: 'Lobs salt-crusted stones from behind the reefclaws.',
  },
  shellback: {
    name: 'Shellback', side: 'enemy', hp: 36, atk: 10, def: 6, spd: 3, move: 3,
    range: [1, 1], weapon: 'Wrecking maul', sound: 'hit', skill: null,
    colour: '#a8b8a0', cloak: '#46523e', role: 'Raider brute',
    blurb: 'A walking breakwater of barnacled shell. Slow, and very hard to shift.',
  },
  misthag: {
    name: 'Mist Hag', side: 'enemy', hp: 19, atk: 8, def: 2, spd: 8, move: 4,
    range: [1, 3], weapon: 'Fog needles', sound: 'bolt', skill: 'hex',
    colour: '#9fb6c9', cloak: '#3c4c5c', role: 'Raider hexer',
    blurb: 'Weaves harbour fog into eyes and boots: blinds and slows her victims.',
  },
  bell: {
    name: 'The Drowned Bell', side: 'enemy', hp: 48, atk: 12, def: 5, spd: 4, move: 3,
    range: [1, 2], weapon: 'Bell-clapper slam', sound: 'bell', skill: 'toll', boss: true,
    colour: '#c9a86a', cloak: '#4a3d24', role: 'Boss',
    blurb: 'The sunken harbour bell, hauled up and hungry. Its toll can stun everyone near it.',
  },
};

/** Skills: cooldown in rounds, targeting kind, and the text the panel shows. */
export const SKILLS = {
  aegis: {
    name: 'Aegis Stance', cooldown: 3, target: 'self', range: [0, 0],
    blurb: 'Shield yourself and adjacent allies for 7. Shields absorb damage before HP.',
  },
  pierce: {
    name: 'Piercing Harpoon', cooldown: 3, target: 'enemy', range: [2, 4],
    blurb: 'Range 2-4. Ignores kelp cover and halves defence. +3 damage.',
  },
  mend: {
    name: 'Mend by Lanternlight', cooldown: 2, target: 'ally', range: [1, 3],
    blurb: 'Restore 15 HP to an ally within 3 tiles and grant Haste (+2 move next round).',
  },
  tempest: {
    name: 'Chain Tempest', cooldown: 3, target: 'enemy', range: [1, 3],
    blurb: 'Lightning strikes the target and every enemy beside it for 75% damage. Always hits.',
  },
  venom: {
    name: 'Venom Dart', cooldown: 2, target: 'enemy', range: [1, 2],
    blurb: 'Range 1-2. Deals 6 damage and poisons: 4 damage at the start of each of its next 3 rounds.',
  },
  hex: {
    name: 'Fog Hex', cooldown: 3, target: 'enemy', range: [1, 3],
    blurb: 'Blinds (-28% hit) and slows (-2 move) a warden for 2 rounds.',
  },
  toll: {
    name: 'Drowned Toll', cooldown: 3, target: 'self', range: [0, 0],
    blurb: 'Every warden within 2 tiles takes 7 damage and may be stunned (45%).',
  },
};

/** Status effects shown as pips on a unit and explained in the unit card. */
export const STATUSES = {
  poison: { name: 'Poisoned', colour: '#7fd08a', blurb: 'Takes 4 damage at the start of its side\u2019s phase.' },
  stun: { name: 'Stunned', colour: '#ffd977', blurb: 'Skips its next activation entirely.' },
  shield: { name: 'Shielded', colour: '#57c7d4', blurb: 'Absorbs damage before HP is lost.' },
  blind: { name: 'Blinded', colour: '#9fb6c9', blurb: '-28% chance to hit.' },
  haste: { name: 'Hasted', colour: '#f2b04e', blurb: '+2 movement this round.' },
  slow: { name: 'Slowed', colour: '#b79ced', blurb: '-2 movement this round.' },
  guard: { name: 'Guarding', colour: '#e8e3d5', blurb: '+3 defence until its next phase.' },
};

export const DIFFICULTIES = [
  { id: 'story', name: 'Calm Tide', enemyHp: 0.8, enemyAtk: -1, blurb: 'Raiders are frailer and hit softer. Learn the shoal.' },
  { id: 'standard', name: 'Lantern Watch', enemyHp: 1, enemyAtk: 0, blurb: 'The intended watch. Terrain and forecasts matter.' },
  { id: 'storm', name: 'Storm Surge', enemyHp: 1.12, enemyAtk: 1, blurb: 'Tougher, harder-hitting raiders. For seasoned wardens.' },
];

/**
 * The campaign: three maps, west to east. Player spawns are shared class order;
 * enemy spawns are [classId, x, y]. Map strings are ROWS lines of COLS characters.
 */
export const MAPS = [
  {
    name: 'Map 1 — Lantern Shoal',
    objective: 'Defeat every raider. Keep the Lantern lit.',
    intro: 'Wreckers have come for the lantern oil. Hold the shoal, wardens.',
    grid: [
      '....kk....~.',
      '..r...k...~.',
      '.....m....~.',
      '.kk....rr.==',
      '.k..L.....==',
      '....mm..k.~.',
      '..r....kk.~.',
      '.....m....~.',
      '.kk....r..~.',
      '....kk....~.',
    ],
    players: [[1, 2], [1, 4], [2, 4], [1, 6], [2, 7]],
    enemies: [
      ['reefclaw', 9, 2], ['reefclaw', 9, 7], ['slinger', 10, 4],
      ['reefclaw', 8, 5], ['slinger', 11, 8], ['shellback', 9, 5],
    ],
  },
  {
    name: 'Map 2 — The Broken Causeway',
    objective: 'Cross the channel and rout the raiders on the far bank.',
    intro: 'The causeway is cut in two places. The Runner can wade; the rest must use the planks.',
    grid: [
      '...k~~....k.',
      '.r..~~..r...',
      '....~~...kk.',
      '.kk.==...m..',
      '....~~..rr..',
      '..m.~~....k.',
      '....==..k...',
      '.r..~~...m..',
      '....~~.kk...',
      '..k.~~....r.',
    ],
    players: [[1, 2], [0, 4], [1, 5], [0, 7], [2, 8]],
    enemies: [
      ['reefclaw', 8, 3], ['reefclaw', 9, 6], ['slinger', 10, 2],
      ['misthag', 10, 5], ['shellback', 8, 5], ['slinger', 11, 8],
      ['reefclaw', 7, 8],
    ],
  },
  {
    name: 'Map 3 — Bell Reef',
    objective: 'Silence the Drowned Bell and scatter its crew.',
    intro: 'They hauled the sunken bell onto the reef. When it tolls, cover your ears — or spread out.',
    grid: [
      '..kk....kk..',
      '.r...mm...r.',
      '....k..k....',
      '.m...rr...m.',
      '...k....k...',
      '..m..kk..m..',
      '....k..k....',
      '.r...mm...r.',
      '..kk....kk..',
      '.....LL.....',
    ],
    players: [[2, 8], [1, 7], [3, 8], [1, 8], [4, 7]],
    enemies: [
      ['bell', 6, 2], ['shellback', 5, 3], ['misthag', 8, 3],
      ['reefclaw', 4, 4], ['reefclaw', 8, 5], ['slinger', 9, 1],
      ['slinger', 3, 1], ['reefclaw', 6, 5],
    ],
  },
];

export const PLAYER_ORDER = ['warden', 'harpooner', 'keeper', 'stormcaller', 'runner'];
