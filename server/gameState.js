// ─────────────────────────────────────────────
// server/gameState.js
// Authoritative game logic — runs on server only.
// Mirrors client/js/game.js but server is source of truth.
// ─────────────────────────────────────────────

const { hexKey, hexNeighbors, revealAround, generateMap, hexDistance } = require('./mapGen');

// ── Unit & structure defs (duplicated from client for server validation) ──
const UNIT_DEFS = {
  pawn:     { maxhp:3, atk:1, move:2, range:1, cost:{food:1,gold:1},  tier:0 },
  spearman: { maxhp:4, atk:2, move:2, range:1, cost:{food:2,gold:2},  tier:1 },
  archer:   { maxhp:3, atk:2, move:2, range:2, cost:{food:2,gold:3},  tier:1 },
  knight:   { maxhp:5, atk:3, move:3, range:1, cost:{food:3,gold:4},  tier:2 },
};
const BARRACKS_UNLOCK = { pawn:0, spearman:1, archer:1, knight:2 };
const STRUCTURE_COSTS = {
  road:     { wood:2, gold:1 },
  farm:     { wood:3, gold:2 },
  barracks: { wood:4, gold:3 },
  barracks2:{ wood:3, gold:4 },
  barracks3:{ wood:4, gold:6 },
};

// ── Factory ───────────────────────────────────
function createGame(seed) {
  const { tiles } = generateMap(seed);
  return {
    phase: 'placement',
    placementTurn: 0,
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

function makePlayer(id) {
  return { id, resources:{gold:5,wood:3,food:3}, barracksLevel:0, cityPos:null, _uid:0 };
}

function makeUnit(pid, type, q, r, counter) {
  const def = UNIT_DEFS[type];
  return { id:`${pid}-${counter}`, owner:pid, type, q, r,
           hp:def.maxhp, maxhp:def.maxhp, movedThisTurn:false, desertTurnsHere:0 };
}

// ── Actions ───────────────────────────────────
function placeCityCenter(state, pid, q, r) {
  if (state.phase !== 'placement') return err('Wrong phase');
  if (state.placementTurn !== pid)  return err('Not your placement turn');
  const tile = state.tiles[hexKey(q,r)];
  const canSee = tile?.revealed || tile?.revealedFor?.[pid];
  if (!canSee)         return err('Tile not revealed');
  if (tile.structure)  return err('Tile occupied');

  tile.structure = { type:'city', owner:pid };
  state.players[pid].cityPos = { q, r };

  // Auto road + farm
  const free = hexNeighbors(q,r)
    .map(n => state.tiles[hexKey(n.q,n.r)])
    .filter(t => (t?.revealed || t?.revealedFor?.[pid]) && !t.structure);
  if (free[0]) free[0].structure = { type:'road', owner:pid };
  if (free[1]) free[1].structure = { type:'farm', owner:pid };

  // Starting pawn
  const p = state.players[pid];
  state.units.push(makeUnit(pid,'pawn',q,r,p._uid++));

  state.placementTurn++;
  if (state.placementTurn >= 2) {
    // Both placed — promote all revealedFor tiles to shared revealed
    for (const tile of Object.values(state.tiles)) {
      if (tile.revealedFor?.[0] || tile.revealedFor?.[1]) tile.revealed = true;
      delete tile.revealedFor;
    }
    state.phase = 'game';
    state.currentPlayer = 0;
    state.actionsLeft = 3;
    log(state,'Game started! Player 1 goes first.');
  }
  return ok();
}

function moveUnit(state, pid, unitId, toQ, toR) {
  if (!canAct(state,pid)) return err('Not your turn / no actions');
  const unit = findUnit(state,unitId);
  if (!unit || unit.owner!==pid) return err('Not your unit');
  if (unit.movedThisTurn)        return err('Already moved');
  const toTile = state.tiles[hexKey(toQ,toR)];
  if (!toTile) return err('Invalid tile');
  if (findUnitAt(state,toQ,toR)) return err('Tile occupied');

  unit.q = toQ; unit.r = toR; unit.movedThisTurn = true;
  revealAround(state.tiles, toQ, toR);

  const events = [];
  if (!toTile.goldClaimed && toTile.firstGold > 0) {
    state.players[pid].resources.gold += toTile.firstGold;
    toTile.goldClaimed = true;
    events.push({type:'gold', amount:toTile.firstGold, q:toQ, r:toR});
    log(state,`P${pid+1} claimed ${toTile.firstGold} gold`);
  }
  if (toTile.terrain==='desert') {
    unit.desertTurnsHere = (unit.desertTurnsHere||0)+1;
    if (unit.desertTurnsHere > 1) {
      unit.hp -= 1;
      events.push({type:'damage',amount:1,unitId,q:toQ,r:toR});
      if (!toTile.desertTreasureRevealed) {
        toTile.desertTreasureRevealed = true;
        if (toTile.hasDesertTreasure) {
          state.players[pid].resources.gold += toTile.desertTreasureAmount;
          events.push({type:'treasure',amount:toTile.desertTreasureAmount,q:toQ,r:toR});
        }
      }
      if (unit.hp <= 0) { removeUnit(state,unit); events.push({type:'unitDied',unitId}); }
    }
  } else { unit.desertTurnsHere = 0; }

  spendAction(state);
  return ok(events);
}

function attackUnit(state, pid, attackerId, defenderId) {
  if (!canAct(state,pid)) return err('Not your turn');
  const atk = findUnit(state,attackerId);
  const def = findUnit(state,defenderId);
  if (!atk||atk.owner!==pid)   return err('Not your unit');
  if (!def||def.owner===pid)    return err('Invalid target');
  if (atk.movedThisTurn)        return err('Already acted');

  const defTile = state.tiles[hexKey(def.q,def.r)];
  const atkDef  = UNIT_DEFS[atk.type];
  const defDef  = UNIT_DEFS[def.type];
  let atkPow = atkDef.atk + (atk.type==='spearman'&&def.type==='knight'?1:0);
  const defBonus = defTile?.terrain==='tundra' ? 1 : 0;
  const defHpLost = Math.max(1, atkPow - defBonus);

  let atkHpLost = 0;
  const dist = hexDistance({q:atk.q,r:atk.r},{q:def.q,r:def.r});
  if (defDef.range >= dist) {
    atkHpLost = Math.max(0, Math.floor(defDef.atk/2) + (def.type==='spearman'&&atk.type==='knight'?1:0));
  }

  atk.hp -= atkHpLost;
  def.hp -= defHpLost;
  atk.movedThisTurn = true;

  const events = [{type:'combat',attackerId,defenderId,atkHpLost,defHpLost}];
  log(state,`P${pid+1} attacked (-${defHpLost} HP)`);

  if (def.hp<=0) { removeUnit(state,def); events.push({type:'unitDied',unitId:defenderId,q:def.q,r:def.r}); checkWin(state,def.owner,events); }
  if (atk.hp<=0) { removeUnit(state,atk); events.push({type:'unitDied',unitId:attackerId,q:atk.q,r:atk.r}); }

  spendAction(state);
  return ok(events);
}

function attackStructure(state, pid, attackerId, tileQ, tileR) {
  if (!canAct(state,pid)) return err('Not your turn');
  const atk = findUnit(state,attackerId);
  if (!atk||atk.owner!==pid||atk.movedThisTurn) return err('Invalid attacker');
  const tile = state.tiles[hexKey(tileQ,tileR)];
  if (tile?.structure?.type!=='city'||tile.structure.owner===pid) return err('No enemy city here');
  const dist = hexDistance({q:atk.q,r:atk.r},{q:tileQ,r:tileR});
  if (dist>1) return err('Must be adjacent');

  tile.structure = null;
  state.players[1-pid].cityPos = null;
  state.winner = pid;
  state.phase = 'ended';
  atk.movedThisTurn = true;
  log(state,`Player ${pid+1} wins!`);
  spendAction(state);
  return ok([{type:'gameWon',winner:pid}]);
}

function buildStructure(state, pid, type, q, r) {
  if (!canAct(state,pid)) return err('Not your turn');
  const tile = state.tiles[hexKey(q,r)];
  if (!tile?.revealed) return err('Tile not revealed');
  const cost = STRUCTURE_COSTS[type];
  if (!cost) return err('Unknown structure');

  if (type==='barracks2') {
    if (tile.structure?.type!=='barracks'||tile.structure.owner!==pid) return err('Need Barracks here');
  } else if (type==='barracks3') {
    if (tile.structure?.type!=='barracks2'||tile.structure.owner!==pid) return err('Need Barracks II here');
  } else {
    if (tile.structure) return err('Tile occupied');
  }

  const p = state.players[pid];
  for (const [res,amt] of Object.entries(cost)) {
    if ((p.resources[res]||0)<amt) return err(`Not enough ${res}`);
  }
  for (const [res,amt] of Object.entries(cost)) p.resources[res]-=amt;

  tile.structure = { type, owner:pid };
  if (type==='barracks')  p.barracksLevel = Math.max(p.barracksLevel,1);
  if (type==='barracks2') p.barracksLevel = Math.max(p.barracksLevel,2);
  if (type==='barracks3') p.barracksLevel = Math.max(p.barracksLevel,3);

  log(state,`P${pid+1} built ${type}`);
  spendAction(state);
  return ok();
}

function spawnUnit(state, pid, type, q, r) {
  if (!canAct(state,pid)) return err('Not your turn');
  const tile = state.tiles[hexKey(q,r)];
  const isCity     = tile?.structure?.type==='city'            && tile.structure.owner===pid;
  const isBarracks = tile?.structure?.type?.startsWith('barracks') && tile.structure.owner===pid;
  if (!isCity&&!isBarracks) return err('Spawn at City or Barracks');
  if (findUnitAt(state,q,r)) return err('Tile occupied');

  const def = UNIT_DEFS[type];
  if (!def) return err('Unknown unit');
  const p = state.players[pid];
  const tierNeeded = BARRACKS_UNLOCK[type];
  const levelNeeded = tierNeeded + (tierNeeded>0?1:0);
  if (p.barracksLevel<levelNeeded) return err(`Need Barracks level ${levelNeeded}`);
  for (const [res,amt] of Object.entries(def.cost)) {
    if ((p.resources[res]||0)<amt) return err(`Not enough ${res}`);
  }
  for (const [res,amt] of Object.entries(def.cost)) p.resources[res]-=amt;

  const unit = makeUnit(pid,type,q,r,p._uid++);
  unit.movedThisTurn = true;
  state.units.push(unit);
  log(state,`P${pid+1} spawned ${type}`);
  spendAction(state);
  return ok();
}

function endTurn(state, pid) {
  if (state.currentPlayer!==pid) return err('Not your turn');
  const p = state.players[pid];
  const events = [];

  // Yield: units on terrain
  state.units.filter(u=>u.owner===pid).forEach(u=>{
    const t = state.tiles[hexKey(u.q,u.r)];
    if (!t?.revealed) return;
    if (t.terrain==='forest')                           p.resources.wood=(p.resources.wood||0)+1;
    if (t.terrain==='plains'||t.terrain==='grassland')  p.resources.food=(p.resources.food||0)+1;
  });

  // Farm gold
  const farmCount = Object.values(state.tiles)
    .filter(t=>t.structure?.type==='farm'&&t.structure.owner===pid).length;
  if (farmCount>0) {
    const roll = Math.floor(Math.random()*6)+1;
    const gain = roll*farmCount;
    p.resources.gold=(p.resources.gold||0)+gain;
    events.push({type:'farmIncome',amount:gain,roll,farmCount});
    log(state,`P${pid+1} farms: ${roll}×${farmCount}=+${gain} gold`);
  }

  state.units.filter(u=>u.owner===pid).forEach(u=>{ u.movedThisTurn=false; });
  state.currentPlayer = 1-pid;
  state.actionsLeft = 3;
  state.turn++;
  log(state,`Player ${state.currentPlayer+1}'s turn (T${state.turn})`);
  return ok(events);
}

// ── Helpers ───────────────────────────────────
function canAct(state,pid) { return state.phase==='game' && state.currentPlayer===pid && state.actionsLeft>0; }
function spendAction(state) { state.actionsLeft=Math.max(0,state.actionsLeft-1); }
function findUnit(state,id) { return state.units.find(u=>u.id===id); }
function findUnitAt(state,q,r) { return state.units.find(u=>u.q===q&&u.r===r); }
function removeUnit(state,unit) { state.units=state.units.filter(u=>u.id!==unit.id); }
function log(state,msg) { state.log.push(msg); if(state.log.length>50) state.log.shift(); }
function ok(events=[]) { return { ok:true, events }; }
function err(msg) { return { ok:false, msg }; }
function checkWin(state,lostPid,events) {
  const p = state.players[lostPid];
  const hasCity = p.cityPos && state.tiles[hexKey(p.cityPos.q,p.cityPos.r)]?.structure?.type==='city';
  const hasUnits = state.units.some(u=>u.owner===lostPid);
  if (!hasCity&&!hasUnits) {
    state.winner=1-lostPid; state.phase='ended';
    events.push({type:'gameWon',winner:state.winner});
  }
}

module.exports = { createGame, placeCityCenter, moveUnit, attackUnit, attackStructure, buildStructure, spawnUnit, endTurn };
