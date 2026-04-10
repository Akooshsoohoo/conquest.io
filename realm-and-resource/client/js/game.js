// ─────────────────────────────────────────────
// game.js  —  game state, turn logic, action handlers
// This runs on the CLIENT but mirrors server state.
// The server (gameState.js) is the true authority.
// ─────────────────────────────────────────────

import { hexKey, hexNeighbors, revealAround, generateMap, GRID_RADIUS } from './map.js';
import { UNIT_DEFS, BARRACKS_UNLOCK, calcCombat } from './units.js';

// ── Structure definitions ────────────────────
export const STRUCTURE_DEFS = {
  city:      { name: 'City Center',     cost: null,               icon: 'C', color: '#c4aa5a' },
  road:      { name: 'Road',            cost: { wood: 2, gold: 1 }, icon: 'R', color: '#9a8a6a' },
  farm:      { name: 'Farm',            cost: { wood: 3, gold: 2 }, icon: 'F', color: '#8ac84a' },
  barracks:  { name: 'Barracks',        cost: { wood: 4, gold: 3 }, icon: 'B', color: '#7a9aca' },
  barracks2: { name: 'Barracks II',     cost: { wood: 3, gold: 4 }, icon: 'B2', color: '#5a7aaa' },
  barracks3: { name: 'Barracks III',    cost: { wood: 4, gold: 6 }, icon: 'B3', color: '#3a5a8a' },
};

// ── Initial player state ──────────────────────
function makePlayer(id) {
  return {
    id,
    resources: { gold: 5, wood: 3, food: 3 },
    barracksLevel: 0,
    cityPos: null,    // { q, r } set during placement
    _unitCounter: 0,
  };
}

// ── Create a new unit ────────────────────────
export function makeUnit(playerId, type, q, r, idCounter) {
  return {
    id: `${playerId}-${idCounter}`,
    owner: playerId,
    type,
    q, r,
    hp: UNIT_DEFS[type].maxhp,
    maxhp: UNIT_DEFS[type].maxhp,
    movedThisTurn: false,
    desertTurnsHere: 0,
  };
}

// ── Initial game state ───────────────────────
export function createInitialState(seed) {
  const { tiles } = generateMap(seed);
  return {
    phase: 'placement',   // placement | game | ended
    placementTurn: 0,     // 0 = P1 placing, 1 = P2 placing
    currentPlayer: 0,
    actionsLeft: 3,
    turn: 1,
    tiles,
    players: [makePlayer(0), makePlayer(1)],
    units: [],
    winner: null,
    log: [],
  };
}

// ── Placement phase ──────────────────────────
export function placeCityCenter(state, playerId, q, r) {
  const tile = state.tiles[hexKey(q, r)];
  if (!tile || !tile.revealed) return { ok: false, msg: 'Not a revealed tile' };
  if (tile.structure) return { ok: false, msg: 'Tile already occupied' };
  if (state.placementTurn !== playerId) return { ok: false, msg: 'Not your placement turn' };

  tile.structure = { type: 'city', owner: playerId };
  state.players[playerId].cityPos = { q, r };

  // Auto-place starting road + farm on nearest free revealed neighbors
  const neighbors = hexNeighbors(q, r).filter(n => {
    const t = state.tiles[hexKey(n.q, n.r)];
    return t && t.revealed && !t.structure;
  });
  if (neighbors[0]) state.tiles[hexKey(neighbors[0].q, neighbors[0].r)].structure = { type: 'road',  owner: playerId };
  if (neighbors[1]) state.tiles[hexKey(neighbors[1].q, neighbors[1].r)].structure = { type: 'farm', owner: playerId };

  // Starting pawn
  const p = state.players[playerId];
  state.units.push(makeUnit(playerId, 'pawn', q, r, p._unitCounter++));

  // Advance placement
  state.placementTurn++;
  if (state.placementTurn >= 2) {
    state.phase = 'game';
    state.currentPlayer = 0;
    state.actionsLeft = 3;
    appendLog(state, 'Game started! Player 1 goes first.');
  }

  return { ok: true };
}

// ── Move action ──────────────────────────────
export function moveUnit(state, playerId, unitId, toQ, toR) {
  if (!canAct(state, playerId)) return { ok: false, msg: 'Not your turn or no actions left' };
  const unit = state.units.find(u => u.id === unitId);
  if (!unit || unit.owner !== playerId) return { ok: false, msg: 'Not your unit' };
  if (unit.movedThisTurn) return { ok: false, msg: 'Unit already moved' };

  const toTile = state.tiles[hexKey(toQ, toR)];
  if (!toTile) return { ok: false, msg: 'Invalid tile' };

  const occupant = state.units.find(u => u.q === toQ && u.r === toR);
  if (occupant) return { ok: false, msg: 'Tile occupied' };

  // Clear desert counter if leaving desert
  const fromTile = state.tiles[hexKey(unit.q, unit.r)];
  if (fromTile?.terrain !== 'desert') unit.desertTurnsHere = 0;

  unit.q = toQ;
  unit.r = toR;
  unit.movedThisTurn = true;

  // Reveal around new position (shared for both players)
  revealAround(state.tiles, toQ, toR);

  // First-time gold reward
  const events = [];
  if (!toTile.goldClaimed && toTile.firstGold > 0) {
    state.players[playerId].resources.gold += toTile.firstGold;
    toTile.goldClaimed = true;
    events.push({ type: 'gold', amount: toTile.firstGold, q: toQ, r: toR });
    appendLog(state, `P${playerId+1} revealed tile and claimed ${toTile.firstGold} gold!`);
  }

  // Desert tracking
  if (toTile.terrain === 'desert') {
    unit.desertTurnsHere = (unit.desertTurnsHere || 0) + 1;
    if (unit.desertTurnsHere > 1) {
      unit.hp -= 1;
      events.push({ type: 'damage', amount: 1, unitId, q: toQ, r: toR });
      appendLog(state, `P${playerId+1}'s ${UNIT_DEFS[unit.type].name} took 1 desert damage`);
      // Reveal treasure on first time unit takes damage here
      if (!toTile.desertTreasureRevealed) {
        toTile.desertTreasureRevealed = true;
        if (toTile.hasDesertTreasure) {
          state.players[playerId].resources.gold += toTile.desertTreasureAmount;
          events.push({ type: 'treasure', amount: toTile.desertTreasureAmount, q: toQ, r: toR });
          appendLog(state, `Desert treasure found! +${toTile.desertTreasureAmount} gold`);
        }
      }
      if (unit.hp <= 0) {
        removeUnit(state, unit);
        events.push({ type: 'unitDied', unitId, q: toQ, r: toR });
      }
    }
  } else {
    unit.desertTurnsHere = 0;
  }

  spendAction(state);
  return { ok: true, events };
}

// ── Attack action ────────────────────────────
export function attackUnit(state, playerId, attackerId, defenderId) {
  if (!canAct(state, playerId)) return { ok: false, msg: 'Not your turn or no actions left' };
  const attacker = state.units.find(u => u.id === attackerId);
  const defender = state.units.find(u => u.id === defenderId);
  if (!attacker || attacker.owner !== playerId) return { ok: false, msg: 'Not your unit' };
  if (!defender || defender.owner === playerId) return { ok: false, msg: 'Invalid target' };
  if (attacker.movedThisTurn) return { ok: false, msg: 'Unit already acted' };

  const defTile = state.tiles[hexKey(defender.q, defender.r)];
  const { attackerHpLost, defenderHpLost } = calcCombat(attacker, defender, defTile);

  attacker.hp -= attackerHpLost;
  defender.hp -= defenderHpLost;
  attacker.movedThisTurn = true;

  const events = [
    { type: 'combat', attackerId, defenderId, attackerHpLost, defenderHpLost }
  ];

  appendLog(state, `P${playerId+1} ${UNIT_DEFS[attacker.type].name} attacked P${defender.owner+1} ${UNIT_DEFS[defender.type].name} (-${defenderHpLost} HP)`);

  if (defender.hp <= 0) {
    removeUnit(state, defender);
    events.push({ type: 'unitDied', unitId: defenderId, q: defender.q, r: defender.r });
    appendLog(state, `${UNIT_DEFS[defender.type].name} destroyed!`);
    checkCityCapture(state, defender.owner, events);
  }
  if (attacker.hp <= 0) {
    removeUnit(state, attacker);
    events.push({ type: 'unitDied', unitId: attackerId, q: attacker.q, r: attacker.r });
  }

  spendAction(state);
  return { ok: true, events };
}

// ── Attack structure (city capture) ──────────
export function attackStructure(state, playerId, attackerId, tileQ, tileR) {
  if (!canAct(state, playerId)) return { ok: false, msg: 'Not your turn or no actions left' };
  const attacker = state.units.find(u => u.id === attackerId);
  if (!attacker || attacker.owner !== playerId) return { ok: false, msg: 'Not your unit' };
  if (attacker.movedThisTurn) return { ok: false, msg: 'Unit already acted' };

  const tile = state.tiles[hexKey(tileQ, tileR)];
  if (!tile?.structure || tile.structure.owner === playerId) return { ok: false, msg: 'No enemy structure here' };
  if (tile.structure.type !== 'city') return { ok: false, msg: 'Can only directly attack city centers' };

  // Must be adjacent
  const dist = Math.max(Math.abs(attacker.q - tileQ), Math.abs(attacker.r - tileR),
    Math.abs((-attacker.q - attacker.r) - (-tileQ - tileR)));
  if (dist > 1) return { ok: false, msg: 'Must be adjacent to attack city' };

  // Capturing the city ends the game
  tile.structure = null;
  state.players[1 - playerId].cityPos = null;
  state.winner = playerId;
  state.phase = 'ended';
  attacker.movedThisTurn = true;
  appendLog(state, `Player ${playerId+1} captured Player ${2-playerId}'s City Center and WINS!`);

  spendAction(state);
  return { ok: true, events: [{ type: 'gameWon', winner: playerId }] };
}

// ── Build action ─────────────────────────────
export function buildStructure(state, playerId, type, q, r) {
  if (!canAct(state, playerId)) return { ok: false, msg: 'Not your turn or no actions left' };

  const tile = state.tiles[hexKey(q, r)];
  if (!tile || !tile.revealed) return { ok: false, msg: 'Tile not revealed' };

  const p = state.players[playerId];
  const def = STRUCTURE_DEFS[type];
  if (!def?.cost) return { ok: false, msg: 'Unknown structure' };

  // Upgrade path checks
  if (type === 'barracks2') {
    if (tile.structure?.type !== 'barracks' || tile.structure.owner !== playerId)
      return { ok: false, msg: 'Need your Barracks here to upgrade' };
  } else if (type === 'barracks3') {
    if (tile.structure?.type !== 'barracks2' || tile.structure.owner !== playerId)
      return { ok: false, msg: 'Need Barracks II here to upgrade' };
  } else {
    if (tile.structure) return { ok: false, msg: 'Tile already has a structure' };
  }

  // Cost check
  for (const [res, amt] of Object.entries(def.cost)) {
    if ((p.resources[res] || 0) < amt) return { ok: false, msg: `Not enough ${res}` };
  }
  for (const [res, amt] of Object.entries(def.cost)) p.resources[res] -= amt;

  tile.structure = { type, owner: playerId };

  // Track barracks level
  if (type === 'barracks')  p.barracksLevel = Math.max(p.barracksLevel, 1);
  if (type === 'barracks2') p.barracksLevel = Math.max(p.barracksLevel, 2);
  if (type === 'barracks3') p.barracksLevel = Math.max(p.barracksLevel, 3);

  appendLog(state, `P${playerId+1} built ${def.name}`);
  spendAction(state);
  return { ok: true };
}

// ── Spawn action ─────────────────────────────
export function spawnUnit(state, playerId, type, q, r) {
  if (!canAct(state, playerId)) return { ok: false, msg: 'Not your turn or no actions left' };

  const tile = state.tiles[hexKey(q, r)];
  const p = state.players[playerId];
  const def = UNIT_DEFS[type];
  if (!def) return { ok: false, msg: 'Unknown unit type' };

  const isOwnCity = tile?.structure?.type === 'city' && tile.structure.owner === playerId;
  const isOwnBarracks = tile?.structure?.type?.startsWith('barracks') && tile.structure.owner === playerId;
  if (!isOwnCity && !isOwnBarracks) return { ok: false, msg: 'Must spawn at your City or Barracks' };

  const occupied = state.units.find(u => u.q === q && u.r === r);
  if (occupied) return { ok: false, msg: 'Tile is occupied' };

  const tierNeeded = BARRACKS_UNLOCK[type];
  if (p.barracksLevel < tierNeeded + (tierNeeded > 0 ? 1 : 0))
    return { ok: false, msg: `Need higher Barracks level for ${def.name}` };

  for (const [res, amt] of Object.entries(def.cost)) {
    if ((p.resources[res] || 0) < amt) return { ok: false, msg: `Not enough ${res}` };
  }
  for (const [res, amt] of Object.entries(def.cost)) p.resources[res] -= amt;

  const unit = makeUnit(playerId, type, q, r, p._unitCounter++);
  unit.movedThisTurn = true; // can't move turn spawned
  state.units.push(unit);

  appendLog(state, `P${playerId+1} spawned ${def.name}`);
  spendAction(state);
  return { ok: true };
}

// ── End turn ─────────────────────────────────
export function endTurn(state, playerId) {
  if (state.currentPlayer !== playerId) return { ok: false, msg: 'Not your turn' };

  const p = state.players[playerId];
  const events = [];

  // Collect resources from revealed tiles with own structures
  Object.values(state.tiles).forEach(t => {
    if (!t.revealed) return;
    const terrain = t.terrain;
    // Base yield: any revealed tile with a unit on it
    const hasUnit = state.units.some(u => u.q === t.q && u.r === t.r && u.owner === playerId);
    if (hasUnit) {
      if (terrain === 'forest')    p.resources.wood = (p.resources.wood || 0) + 1;
      if (terrain === 'plains' || terrain === 'grassland') p.resources.food = (p.resources.food || 0) + 1;
    }
  });

  // Gold from farms: roll d6 × farm count
  const farmCount = Object.values(state.tiles).filter(
    t => t.structure?.type === 'farm' && t.structure.owner === playerId
  ).length;

  let goldGain = 0;
  if (farmCount > 0) {
    const roll = Math.floor(Math.random() * 6) + 1;
    goldGain = roll * farmCount;
    p.resources.gold = (p.resources.gold || 0) + goldGain;
    events.push({ type: 'farmIncome', amount: goldGain, roll, farmCount });
    appendLog(state, `P${playerId+1} farms: rolled ${roll} × ${farmCount} = +${goldGain} gold`);
  }

  // Reset units
  state.units.filter(u => u.owner === playerId).forEach(u => {
    u.movedThisTurn = false;
  });

  // Switch turns
  state.currentPlayer = 1 - playerId;
  state.actionsLeft = 3;
  state.turn++;

  appendLog(state, `Player ${state.currentPlayer + 1}'s turn (Turn ${state.turn})`);
  return { ok: true, events };
}

// ── Helpers ───────────────────────────────────
function canAct(state, playerId) {
  return state.phase === 'game' &&
         state.currentPlayer === playerId &&
         state.actionsLeft > 0;
}

function spendAction(state) {
  state.actionsLeft = Math.max(0, state.actionsLeft - 1);
}

function removeUnit(state, unit) {
  state.units = state.units.filter(u => u.id !== unit.id);
}

function checkCityCapture(state, ownerWhoLostUnit, events) {
  // If a player has no units and no city, they lose
  const p = state.players[ownerWhoLostUnit];
  const stillHasCity = p.cityPos &&
    state.tiles[hexKey(p.cityPos.q, p.cityPos.r)]?.structure?.type === 'city';
  const stillHasUnits = state.units.some(u => u.owner === ownerWhoLostUnit);
  if (!stillHasCity && !stillHasUnits) {
    state.winner = 1 - ownerWhoLostUnit;
    state.phase = 'ended';
    events.push({ type: 'gameWon', winner: state.winner });
  }
}

function appendLog(state, msg) {
  state.log.push(msg);
  if (state.log.length > 50) state.log.shift();
}
