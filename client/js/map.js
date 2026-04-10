// ─────────────────────────────────────────────
// map.js  —  hex math, grid generation, fog of war
// ─────────────────────────────────────────────

export const GRID_RADIUS = 5; // smaller map for dev
export const HEX_SIZE    = 42;
const SQRT3 = Math.sqrt(3);

// ── Terrain config ──────────────────────────
export const TERRAIN = {
  forest:    { color: '#2d5016', label: 'Forest',    yields: { wood: 1 } },
  plains:    { color: '#6b5a1e', label: 'Plains',    yields: { food: 1 } },
  grassland: { color: '#2e5c1e', label: 'Grassland', yields: { food: 1 } },
  tundra:    { color: '#3d5c6e', label: 'Tundra',    yields: {},  defBonus: 1 },
  desert:    { color: '#7a5c1e', label: 'Desert',    yields: {},  damagesUnit: true },
};
const TERRAIN_KEYS    = ['forest','plains','grassland','tundra','desert'];
const TERRAIN_WEIGHTS = [20, 25, 25, 15, 15];

// ── Hex math ────────────────────────────────
export function hexToPixel(q, r, cx, cy, rotation = 0) {
  // rotation: 0 = P1 view (normal), Math.PI = P2 view (flipped)
  let x = HEX_SIZE * (SQRT3 * q + SQRT3 / 2 * r);
  let y = HEX_SIZE * (3 / 2 * r);
  if (rotation !== 0) { x = -x; y = -y; }
  return { x: cx + x, y: cy + y };
}

export function pixelToHex(px, py, cx, cy, rotation = 0) {
  let x = px - cx, y = py - cy;
  if (rotation !== 0) { x = -x; y = -y; }
  x /= HEX_SIZE; y /= HEX_SIZE;
  const q = (SQRT3 / 3 * x - 1 / 3 * y);
  const r = (2 / 3 * y);
  return hexRound(q, r);
}

export function hexRound(q, r) {
  let s = -q - r;
  let rq = Math.round(q), rr = Math.round(r), rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq, r: rr };
}

export function hexDistance(a, b) {
  return Math.max(
    Math.abs(a.q - b.q),
    Math.abs(a.r - b.r),
    Math.abs((-a.q - a.r) - (-b.q - b.r))
  );
}

export function hexNeighbors(q, r) {
  return [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]]
    .map(([dq, dr]) => ({ q: q + dq, r: r + dr }));
}

export function hexKey(q, r) { return `${q},${r}`; }

export function hexCorners(cx, cy, size) {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 180 * (60 * i - 30);
    return { x: cx + size * Math.cos(angle), y: cy + size * Math.sin(angle) };
  });
}

export function hexInGrid(q, r) {
  return Math.abs(q) <= GRID_RADIUS &&
         Math.abs(r) <= GRID_RADIUS &&
         Math.abs(q + r) <= GRID_RADIUS;
}

// ── Map generation ───────────────────────────
export function generateMap(seed) {
  // Simple seeded-ish random using seed
  let s = seed || Math.floor(Math.random() * 999999);
  function rand() {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  }
  function weightedRand() {
    let total = TERRAIN_WEIGHTS.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    for (let i = 0; i < TERRAIN_KEYS.length; i++) {
      r -= TERRAIN_WEIGHTS[i];
      if (r <= 0) return TERRAIN_KEYS[i];
    }
    return TERRAIN_KEYS[TERRAIN_KEYS.length - 1];
  }

  const tiles = {};
  for (let q = -GRID_RADIUS; q <= GRID_RADIUS; q++) {
    for (let r = -GRID_RADIUS; r <= GRID_RADIUS; r++) {
      if (!hexInGrid(q, r)) continue;
      const terrain = weightedRand();
      tiles[hexKey(q, r)] = {
        q, r, terrain,
        revealed: false,
        firstGold: Math.floor(rand() * 3) + 1,        // 1–3 gold on first reveal
        goldClaimed: false,
        structure: null,   // { type, owner }
        hasDesertTreasure: terrain === 'desert' && rand() < 0.4,
        desertTreasureRevealed: false,
        desertTreasureAmount: Math.floor(rand() * 4) + 2,
      };
    }
  }

  // Only reveal P1's starting edge initially.
  // P2's edge reveals after placement (handled in game.js/gameState.js).
  // Each player only sees their own side during placement.
  Object.values(tiles).forEach(t => {
    // P1 bottom edge (high positive r)
    if (t.r >= GRID_RADIUS - 2) t.revealed = true;
    // P2 top edge (high negative r) — stored separately, sent only to P2
    if (t.r <= -(GRID_RADIUS - 2)) t.revealedP2Start = true;
  });

  return { tiles, seed: s };
}

// ── Fog helpers ──────────────────────────────
export function revealAround(tiles, q, r) {
  // Reveal the tile and its immediate neighbors — shared for both players
  const toReveal = [{ q, r }, ...hexNeighbors(q, r)];
  toReveal.forEach(({ q: nq, r: nr }) => {
    const t = tiles[hexKey(nq, nr)];
    if (t) t.revealed = true;
  });
}

export function isRevealed(tiles, q, r) {
  const t = tiles[hexKey(q, r)];
  return t ? t.revealed : false;
}
