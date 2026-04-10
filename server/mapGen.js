// ─────────────────────────────────────────────
// server/mapGen.js  —  hex math + map generation (CommonJS)
// Mirrors client/js/map.js but for Node.js
// ─────────────────────────────────────────────

const GRID_RADIUS = 5;

const TERRAIN_KEYS    = ['forest','plains','grassland','tundra','desert'];
const TERRAIN_WEIGHTS = [20, 25, 25, 15, 15];

function hexKey(q, r) { return `${q},${r}`; }

function hexInGrid(q, r) {
  return Math.abs(q) <= GRID_RADIUS &&
         Math.abs(r) <= GRID_RADIUS &&
         Math.abs(q + r) <= GRID_RADIUS;
}

function hexNeighbors(q, r) {
  return [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]]
    .map(([dq,dr]) => ({ q:q+dq, r:r+dr }));
}

function hexDistance(a, b) {
  return Math.max(
    Math.abs(a.q-b.q), Math.abs(a.r-b.r),
    Math.abs((-a.q-a.r)-(-b.q-b.r))
  );
}

function revealAround(tiles, q, r) {
  [{ q, r }, ...hexNeighbors(q, r)].forEach(({ q:nq, r:nr }) => {
    const t = tiles[hexKey(nq,nr)];
    if (t) t.revealed = true;
  });
}

function generateMap(seed) {
  let s = seed || Math.floor(Math.random() * 999999);
  function rand() { s = (s*9301+49297)%233280; return s/233280; }
  function weightedRand() {
    let total = TERRAIN_WEIGHTS.reduce((a,b)=>a+b,0);
    let r = rand()*total;
    for (let i=0;i<TERRAIN_KEYS.length;i++) { r-=TERRAIN_WEIGHTS[i]; if(r<=0) return TERRAIN_KEYS[i]; }
    return TERRAIN_KEYS[TERRAIN_KEYS.length-1];
  }

  const tiles = {};
  for (let q=-GRID_RADIUS; q<=GRID_RADIUS; q++) {
    for (let r=-GRID_RADIUS; r<=GRID_RADIUS; r++) {
      if (!hexInGrid(q,r)) continue;
      const terrain = weightedRand();
      tiles[hexKey(q,r)] = {
        q, r, terrain,
        revealed: false,
        firstGold: Math.floor(rand()*3)+1,
        goldClaimed: false,
        structure: null,
        hasDesertTreasure: terrain==='desert' && rand()<0.4,
        desertTreasureRevealed: false,
        desertTreasureAmount: Math.floor(rand()*4)+2,
      };
    }
  }

  // Each player starts with only their own edge revealed.
  // revealed: shared fog (both see it)
  // revealedFor: [bool, bool] per-player reveal before game starts
  Object.values(tiles).forEach(t => {
    t.revealedFor = [false, false];
    if (t.r >=  GRID_RADIUS - 2) t.revealedFor[0] = true; // P1 bottom edge
    if (t.r <= -(GRID_RADIUS - 2)) t.revealedFor[1] = true; // P2 top edge
    // A tile counts as revealed in shared fog only once both have placed
    // (handled by stripping revealedFor and setting revealed in placeCityCenter)
  });

  return { tiles, seed: s };
}

module.exports = { hexKey, hexNeighbors, hexDistance, hexInGrid, revealAround, generateMap, GRID_RADIUS };
