// ─────────────────────────────────────────────
// render.js  —  canvas drawing
// Each player sees the map rotated so their edge is at the bottom.
// P1 (id=0): normal orientation  (rotation = 0)
// P2 (id=1): rotated 180°        (rotation = Math.PI)
// ─────────────────────────────────────────────

import { hexToPixel, hexCorners, hexKey, TERRAIN, HEX_SIZE } from './map.js';
import { UNIT_DEFS } from './units.js';
import { STRUCTURE_DEFS } from './game.js';

// ── Colors ───────────────────────────────────
const PLAYER_COLORS = ['#4a8aaa', '#aa4a4a'];
const PLAYER_LIGHT  = ['#7ac4de', '#de7a7a'];
const FOG_COLOR     = '#0e151f';
const FOG_EDGE      = 'rgba(255,255,255,0.03)';
const GRID_EDGE     = 'rgba(255,255,255,0.10)';
const HIGHLIGHT_MOVE   = 'rgba(122,196,222,0.22)';
const HIGHLIGHT_ATTACK = 'rgba(220,100,100,0.28)';
const SELECTED_RING    = '#ffffff';

// ── Main draw call ────────────────────────────
export function drawGame(ctx, state, viewerPid, camera, ui) {
  const { cx, cy } = camera;
  const rot = viewerPid === 1 ? Math.PI : 0;

  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#0a0f16';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  if (!state) return;

  // Draw tiles
  for (const tile of Object.values(state.tiles)) {
    drawTile(ctx, tile, cx, cy, rot, ui);
  }

  // Draw road network lines
  for (const tile of Object.values(state.tiles)) {
    if (tile.revealed && tile.structure?.type === 'road') {
      drawRoadLines(ctx, tile, state.tiles, cx, cy, rot);
    }
  }

  // Draw units
  for (const unit of state.units) {
    const tile = state.tiles[hexKey(unit.q, unit.r)];
    if (!tile?.revealed) continue;
    drawUnit(ctx, unit, cx, cy, rot, ui);
  }
}

// ── Tile ─────────────────────────────────────
function drawTile(ctx, tile, cx, cy, rot, ui) {
  const p = hexToPixel(tile.q, tile.r, cx, cy, rot);
  const corners = hexCorners(p.x, p.y, HEX_SIZE - 1.5);

  ctx.beginPath();
  corners.forEach((c, i) => i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y));
  ctx.closePath();

  if (!tile.revealed) {
    ctx.fillStyle = FOG_COLOR;
    ctx.fill();
    ctx.strokeStyle = FOG_EDGE;
    ctx.lineWidth = 0.5;
    ctx.stroke();
    return;
  }

  // Terrain fill
  ctx.fillStyle = TERRAIN[tile.terrain]?.color ?? '#333';
  ctx.fill();

  // Highlight overlay
  const key = hexKey(tile.q, tile.r);
  if (ui?.moveTiles?.has(key)) {
    ctx.fillStyle = HIGHLIGHT_MOVE;
    ctx.fill();
  }
  if (ui?.attackTiles?.has(key)) {
    ctx.fillStyle = HIGHLIGHT_ATTACK;
    ctx.fill();
  }

  // Grid line
  ctx.strokeStyle = GRID_EDGE;
  ctx.lineWidth = 0.5;
  ctx.stroke();

  // Terrain label (small, subtle)
  ctx.save();
  ctx.font = 'bold 8px "Cinzel", serif';
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  // Counter-rotate text so it's always readable regardless of player perspective
  ctx.translate(p.x, p.y + HEX_SIZE * 0.55);
  if (rot !== 0) ctx.rotate(Math.PI);
  ctx.fillText(TERRAIN[tile.terrain]?.label.slice(0,3).toUpperCase() ?? '', 0, 0);
  ctx.restore();

  // Desert treasure icon
  if (tile.terrain === 'desert') {
    ctx.save();
    ctx.translate(p.x, p.y);
    if (rot !== 0) ctx.rotate(Math.PI);
    ctx.font = '14px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!tile.desertTreasureRevealed) {
      ctx.fillStyle = 'rgba(255,200,60,0.7)';
      ctx.fillText('?', 0, -4);
    } else if (tile.hasDesertTreasure) {
      ctx.fillStyle = '#c4aa5a';
      ctx.fillText('★', 0, -4);
    }
    ctx.restore();
  }

  // Structure
  if (tile.structure) drawStructure(ctx, tile, p, rot);
}

// ── Structure ─────────────────────────────────
function drawStructure(ctx, tile, p, rot) {
  const s = tile.structure;
  const def = STRUCTURE_DEFS[s.type];
  if (!def) return;
  if (s.type === 'road') return; // roads drawn separately

  const col = PLAYER_COLORS[s.owner];
  const light = PLAYER_LIGHT[s.owner];
  const size = s.type === 'city' ? 14 : 11;

  // Background pill
  ctx.save();
  ctx.translate(p.x, p.y - 5);
  if (rot !== 0) ctx.rotate(Math.PI);
  ctx.fillStyle = col + 'cc';
  ctx.strokeStyle = light;
  ctx.lineWidth = 1;
  const w = size * 1.8, h = size * 1.3;
  roundRect(ctx, -w/2, -h/2, w, h, 4);
  ctx.fill(); ctx.stroke();

  // Letter label
  ctx.font = `bold ${size - 2}px "Cinzel", serif`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.icon, 0, 0);
  ctx.restore();
}

// ── Road lines ────────────────────────────────
function drawRoadLines(ctx, tile, tiles, cx, cy, rot) {
  const p = hexToPixel(tile.q, tile.r, cx, cy, rot);
  const owner = tile.structure.owner;
  const neighborDirs = [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]];

  neighborDirs.forEach(([dq, dr]) => {
    const nk = hexKey(tile.q + dq, tile.r + dr);
    const nt = tiles[nk];
    if (!nt?.revealed) return;
    if (nt.structure?.type !== 'road' || nt.structure.owner !== owner) return;
    const np = hexToPixel(nt.q, nt.r, cx, cy, rot);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(np.x, np.y);
    ctx.strokeStyle = PLAYER_LIGHT[owner] + '88';
    ctx.lineWidth = 3;
    ctx.stroke();
  });
}

// ── Unit ─────────────────────────────────────
function drawUnit(ctx, unit, cx, cy, rot, ui) {
  const p = hexToPixel(unit.q, unit.r, cx, cy, rot);
  const def = UNIT_DEFS[unit.type];
  const col = PLAYER_COLORS[unit.owner];
  const light = PLAYER_LIGHT[unit.owner];
  const isSelected = ui?.selectedUnitId === unit.id;
  const hasMoved = unit.movedThisTurn;
  const r = 14;

  ctx.save();

  // Selection ring
  if (isSelected) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
    ctx.strokeStyle = SELECTED_RING;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Body circle
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fillStyle = hasMoved ? col + '88' : col;
  ctx.fill();
  ctx.strokeStyle = light;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Unit letter
  ctx.translate(p.x, p.y);
  if (rot !== 0) ctx.rotate(Math.PI);
  ctx.font = 'bold 11px "Cinzel", serif';
  ctx.fillStyle = hasMoved ? 'rgba(255,255,255,0.4)' : '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.icon, 0, 0);

  ctx.restore();

  // HP bar (always upright)
  drawHPBar(ctx, p.x, p.y + r + 3, unit.hp, unit.maxhp, 28, 4);
}

function drawHPBar(ctx, x, y, hp, maxhp, w, h) {
  const pct = hp / maxhp;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x - w/2, y, w, h);
  ctx.fillStyle = pct > 0.6 ? '#4a9a4a' : pct > 0.3 ? '#9a8a2a' : '#9a3a3a';
  ctx.fillRect(x - w/2, y, w * pct, h);
}

// ── Placement overlay ─────────────────────────
export function drawPlacementHints(ctx, state, viewerPid, camera, hoverKey) {
  const rot = viewerPid === 1 ? Math.PI : 0;
  const { cx, cy } = camera;

  for (const tile of Object.values(state.tiles)) {
    if (!tile.revealed || tile.structure) continue;
    const key = hexKey(tile.q, tile.r);
    const p = hexToPixel(tile.q, tile.r, cx, cy, rot);
    const corners = hexCorners(p.x, p.y, HEX_SIZE - 1.5);

    // Valid placement pulse
    ctx.beginPath();
    corners.forEach((c, i) => i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y));
    ctx.closePath();
    ctx.fillStyle = key === hoverKey
      ? 'rgba(196,170,90,0.25)'
      : 'rgba(196,170,90,0.08)';
    ctx.fill();
    ctx.strokeStyle = key === hoverKey ? 'rgba(196,170,90,0.6)' : 'rgba(196,170,90,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

// ── Floating text (managed externally, drawn here) ──
export function drawFloaters(ctx, floaters) {
  floaters.forEach(f => {
    ctx.save();
    ctx.globalAlpha = f.alpha;
    ctx.font = 'bold 13px "Cinzel", serif';
    ctx.fillStyle = f.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  });
}

// ── Util ─────────────────────────────────────
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}
