// ─────────────────────────────────────────────
// units.js  —  unit definitions, movement, combat
// ─────────────────────────────────────────────

import { hexKey, hexNeighbors, hexDistance, isRevealed } from './map.js';

// ── Definitions ──────────────────────────────
export const UNIT_DEFS = {
  pawn: {
    name: 'Pawn', icon: 'P',
    maxhp: 3, atk: 1, move: 2, range: 1,
    cost: { food: 1, gold: 1 },
    tier: 0,
    desc: 'Basic infantry. 2 move, 1 attack.',
  },
  spearman: {
    name: 'Spearman', icon: 'S',
    maxhp: 4, atk: 2, move: 2, range: 1,
    cost: { food: 2, gold: 2 },
    tier: 1,
    desc: '+1 attack vs Knights.',
  },
  archer: {
    name: 'Archer', icon: 'A',
    maxhp: 3, atk: 2, move: 2, range: 2,
    cost: { food: 2, gold: 3 },
    tier: 1,
    desc: 'Range 2. Can only target revealed tiles.',
  },
  knight: {
    name: 'Knight', icon: 'K',
    maxhp: 5, atk: 3, move: 3, range: 1,
    cost: { food: 3, gold: 4 },
    tier: 2,
    desc: '3 move, strong attacker. Weak to Spearmen.',
  },
};

export const BARRACKS_UNLOCK = {
  pawn: 0, spearman: 1, archer: 1, knight: 2,
};

// ── Movement ─────────────────────────────────
// Returns Set of hex keys the unit can reach this turn
export function getReachableTiles(unit, tiles, allUnits) {
  const def = UNIT_DEFS[unit.type];
  const reachable = new Set();
  const visited = new Map(); // key -> cheapest cost so far
  visited.set(hexKey(unit.q, unit.r), 0);

  const queue = [{ q: unit.q, r: unit.r, cost: 0 }];

  while (queue.length) {
    // Simple priority queue (small map, ok to sort)
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();

    for (const n of hexNeighbors(cur.q, cur.r)) {
      const nk = hexKey(n.q, n.r);
      const tile = tiles[nk];
      if (!tile) continue;

      // Can't move through own units (can attack enemy)
      const occupant = allUnits.find(u => u.q === n.q && u.r === n.r);
      if (occupant && occupant.owner === unit.owner) continue;

      // Road cost: roads owned by this player cost 0.01 (effectively free network)
      let moveCost = 1;
      if (tile.structure?.type === 'road' && tile.structure.owner === unit.owner) {
        moveCost = 0.01;
      }

      const newCost = cur.cost + moveCost;
      if (newCost > def.move) continue;
      if ((visited.get(nk) ?? Infinity) <= newCost) continue;

      visited.set(nk, newCost);
      reachable.add(nk);
      if (!occupant) queue.push({ q: n.q, r: n.r, cost: newCost });
    }
  }

  return reachable;
}

// Returns Set of hex keys the unit can attack this turn
export function getAttackTiles(unit, tiles, allUnits) {
  const def = UNIT_DEFS[unit.type];
  const attackable = new Set();

  for (const [key, tile] of Object.entries(tiles)) {
    if (!tile.revealed) continue; // archer rule: revealed only
    const dist = hexDistance({ q: unit.q, r: unit.r }, { q: tile.q, r: tile.r });
    if (dist < 1 || dist > def.range) continue;
    const occupant = allUnits.find(u => u.q === tile.q && u.r === tile.r);
    if (occupant && occupant.owner !== unit.owner) attackable.add(key);
  }

  return attackable;
}

// ── Combat ───────────────────────────────────
// Returns { attackerHpLost, defenderHpLost }
export function calcCombat(attacker, defender, defenderTile) {
  const atkDef = UNIT_DEFS[attacker.type];
  const defDef = UNIT_DEFS[defender.type];

  let atk = atkDef.atk;
  // Counter: spearman vs knight
  if (attacker.type === 'spearman' && defender.type === 'knight') atk += 1;

  // Tundra defense bonus
  let defBonus = defenderTile?.terrain === 'tundra' ? 1 : 0;
  const defenderHpLost = Math.max(1, atk - defBonus);

  // Counter-attack if defender can reach and isn't melee-blocked
  let attackerHpLost = 0;
  if (defDef.range >= hexDistance({ q: attacker.q, r: attacker.r }, { q: defender.q, r: defender.r })) {
    let counterAtk = Math.max(1, Math.floor(defDef.atk / 2));
    if (defender.type === 'spearman' && attacker.type === 'knight') counterAtk += 1;
    attackerHpLost = Math.max(0, counterAtk);
  }

  return { attackerHpLost, defenderHpLost };
}
