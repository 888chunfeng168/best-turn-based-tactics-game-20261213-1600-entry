// Screenshot scenes behind ?shot=cover|skills|boss|victory. Each one stages a real
// mid-battle position through the same state the game itself uses — units moved
// into contact, wounds and statuses applied, a warden selected with its movement
// range, attack targets and damage forecast on screen — so every screenshot is a
// frame a player could actually reach, frozen for the camera.

function place(state, classId, x, y, hp) {
  const unit = state.units.find((u) => u.classId === classId && u.alive);
  if (!unit) return null;
  unit.x = x;
  unit.y = y;
  if (hp != null) unit.hp = hp;
  return unit;
}

function placeEnemy(state, index, x, y, hp) {
  const enemies = state.units.filter((u) => u.side === 'enemy');
  const unit = enemies[index];
  if (!unit) return null;
  unit.x = x;
  unit.y = y;
  if (hp != null) unit.hp = hp;
  return unit;
}

/** Cover: round 3 on Lantern Shoal, Harpooner on high rock lining up the Shellback. */
function stageCover(game, api) {
  api.startMap(0, null);
  const state = game.state;
  state.round = 3;
  const warden = place(state, 'warden', 5, 4, 24);
  warden.statuses.shield = { turns: 99, amount: 7 };
  const harpooner = place(state, 'harpooner', 7, 3, 19);
  place(state, 'keeper', 3, 5, 27);
  place(state, 'stormcaller', 6, 6, 17);
  const runner = place(state, 'runner', 8, 6, 21);
  runner.acted = true;
  runner.moved = true;
  const reefclaw = placeEnemy(state, 0, 8, 4, 15);
  reefclaw.statuses.poison = { turns: 2, amount: 4 };
  placeEnemy(state, 1, 8, 7, 24);
  placeEnemy(state, 2, 10, 3, 20);
  placeEnemy(state, 3, 9, 2, 18);
  placeEnemy(state, 4, 9, 8, 20);
  const shellback = placeEnemy(state, 5, 9, 5, 31);
  state.log = [
    { text: 'Wreckers have come for the lantern oil. Hold the shoal, wardens.', kind: 'story' },
    { text: 'Skiff Runner\u2019s venom dart bites Reefclaw for 9 — poisoned!', kind: 'good' },
    { text: 'Brine Slinger misses Stormcaller — rolled 71 vs 56% (kelp cover -22).', kind: 'info' },
    { text: 'Breakwater Warden raises an aegis over 2 wardens (shield 7).', kind: 'good' },
    { text: 'Shellback hits Breakwater Warden for 6.', kind: 'bad' },
  ];
  game.banner = null;
  api.selectUnit(harpooner);
  game.pendingTarget = { unit: shellback, kind: 'attack' };
  game.cardUnit = shellback;
  game.hoverTile = { x: shellback.x, y: shellback.y };
}

/** Skills: Chain Tempest about to arc across three clustered raiders on the causeway. */
function stageSkills(game, api) {
  api.startMap(1, null);
  const state = game.state;
  state.round = 4;
  place(state, 'warden', 6, 3, 27);
  place(state, 'harpooner', 3, 5, 22);
  const keeper = place(state, 'keeper', 3, 6, 25);
  keeper.acted = true;
  const stormcaller = place(state, 'stormcaller', 7, 4, 18);
  place(state, 'runner', 6, 7, 25);
  const target = placeEnemy(state, 0, 8, 4, 16);
  placeEnemy(state, 1, 9, 4, 21);
  placeEnemy(state, 2, 10, 2, 20);
  placeEnemy(state, 3, 10, 5, 21);
  placeEnemy(state, 4, 8, 5, 34);
  placeEnemy(state, 5, 11, 8, 14);
  placeEnemy(state, 6, 9, 7, 24);
  state.log = [
    { text: 'The causeway is cut in two places. The Runner can wade; the rest must use the planks.', kind: 'story' },
    { text: 'Mist Hag hexes Harpooner: blinded and slowed by fog.', kind: 'bad' },
    { text: 'Lantern Keeper mends Breakwater Warden for 7 HP and hastens them.', kind: 'good' },
    { text: 'Harpooner hits Brine Slinger for 13 — CRITICAL! (88% to hit).', kind: 'good' },
  ];
  game.banner = null;
  api.selectUnit(stormcaller);
  game.skillMode = true;
  game.pendingTarget = { unit: target, kind: 'skill' };
  game.cardUnit = target;
  game.hoverTile = { x: target.x, y: target.y };
}

/** Boss: the Warden face to face with the Drowned Bell on Bell Reef. */
function stageBoss(game, api) {
  api.startMap(2, null);
  const state = game.state;
  state.round = 6;
  const warden = place(state, 'warden', 6, 3, 21);
  place(state, 'harpooner', 4, 6, 16);
  place(state, 'keeper', 5, 7, 21);
  place(state, 'stormcaller', 8, 7, 13);
  const runner = place(state, 'runner', 8, 4, 18);
  runner.statuses.stun = { turns: 1, amount: 0 };
  const bell = placeEnemy(state, 0, 6, 2, 34);
  placeEnemy(state, 1, 5, 3, 28);
  placeEnemy(state, 2, 8, 3, 15);
  placeEnemy(state, 3, 4, 4, 12);
  placeEnemy(state, 4, 8, 5, 24);
  placeEnemy(state, 5, 9, 1, 20);
  placeEnemy(state, 6, 3, 1, 9);
  placeEnemy(state, 7, 6, 5, 19);
  state.log = [
    { text: 'They hauled the sunken bell onto the reef. When it tolls, spread out.', kind: 'story' },
    { text: 'The Drowned Bell tolls over 2 wardens!', kind: 'bad' },
    { text: 'Skiff Runner is stunned by the toll!', kind: 'bad' },
    { text: 'Stormcaller calls a chain tempest onto 3 raiders!', kind: 'good' },
    { text: 'Harpooner hits The Drowned Bell for 9 (76% to hit).', kind: 'good' },
  ];
  game.banner = null;
  api.selectUnit(warden);
  game.pendingTarget = { unit: bell, kind: 'attack' };
  game.cardUnit = bell;
  game.hoverTile = { x: bell.x, y: bell.y };
}

/** Victory: the campaign scorecard after Bell Reef falls. */
function stageVictory(game, api) {
  api.startMap(2, null);
  const state = game.state;
  state.round = 9;
  const survivors = [
    ['warden', 22, 4], ['harpooner', 15, 3], ['keeper', 19, 1],
    ['stormcaller', 11, 5], ['runner', 17, 3],
  ];
  for (const [classId, hp, kills] of survivors) {
    const unit = state.units.find((u) => u.classId === classId);
    unit.hp = hp;
    unit.kills = kills;
  }
  for (const enemy of state.units.filter((u) => u.side === 'enemy')) {
    enemy.alive = false;
    enemy.hp = 0;
  }
  state.phase = 'over';
  state.outcome = 'victory';
  game.mapsCleared = 3;
  game.campaignStats = { damageDealt: 412, damageTaken: 188, healing: 96, roundsPlayed: 23 };
  game.screen = 'victory';
  game.banner = null;
}

/** Stage the named screenshot scene on the live game object. */
export function stageShot(name, game, api) {
  if (name === 'skills') stageSkills(game, api);
  else if (name === 'boss') stageBoss(game, api);
  else if (name === 'victory') stageVictory(game, api);
  else stageCover(game, api);
}
