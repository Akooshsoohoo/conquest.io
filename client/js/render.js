// ─────────────────────────────────────────────
// render.js  —  canvas drawing
// P1 (id=0): normal orientation  (rotation = 0)
// P2 (id=1): rotated 180° camera, but ALL text/icons drawn upright in screen space
// ─────────────────────────────────────────────

import { hexToPixel, hexCorners, hexKey, TERRAIN, HEX_SIZE } from './map.js';
import { UNIT_DEFS } from './units.js';
import { STRUCTURE_DEFS } from './game.js';

const PLAYER_COLORS = ['#4a8aaa', '#aa4a4a'];
const PLAYER_LIGHT  = ['#7ac4de', '#de7a7a'];
const FOG_COLOR     = '#0b1018';
const GRID_EDGE     = 'rgba(255,255,255,0.09)';
const FOG_EDGE      = 'rgba(255,255,255,0.03)';
const HIGHLIGHT_MOVE   = 'rgba(100,200,240,0.20)';
const HIGHLIGHT_ATTACK = 'rgba(240,80,80,0.22)';

// ── Main draw ────────────────────────────────
export function drawGame(ctx, state, viewerPid, camera, ui) {
  const { cx, cy } = camera;
  const rot = viewerPid === 1 ? Math.PI : 0;

  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#080d13';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!state) return;

  for (const tile of Object.values(state.tiles)) drawTile(ctx, tile, cx, cy, rot, ui);
  for (const tile of Object.values(state.tiles)) {
    if (tile.revealed && tile.structure?.type === 'road') drawRoadLines(ctx, tile, state.tiles, cx, cy, rot);
  }
  for (const unit of state.units) {
    const tile = state.tiles[hexKey(unit.q, unit.r)];
    if (tile?.revealed) drawUnit(ctx, unit, cx, cy, rot, ui);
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

  ctx.fillStyle = TERRAIN[tile.terrain]?.color ?? '#333';
  ctx.fill();

  const key = hexKey(tile.q, tile.r);
  if (ui?.moveTiles?.has(key))   { ctx.fillStyle = HIGHLIGHT_MOVE;   ctx.fill(); }
  if (ui?.attackTiles?.has(key)) { ctx.fillStyle = HIGHLIGHT_ATTACK; ctx.fill(); }
  if (ui?.buildTile === key)     { ctx.fillStyle = 'rgba(196,170,90,0.22)'; ctx.fill(); }

  ctx.strokeStyle = GRID_EDGE;
  ctx.lineWidth = 0.5;
  ctx.stroke();

  // Terrain label — always upright in screen space
  ctx.save();
  ctx.font = '700 8px Cinzel, serif';
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(TERRAIN[tile.terrain]?.label.slice(0,3).toUpperCase() ?? '', p.x, p.y + HEX_SIZE * 0.55);
  ctx.restore();

  // Desert treasure marker — upright
  if (tile.terrain === 'desert') {
    if (!tile.desertTreasureRevealed) {
      drawIcon(ctx, 'question', p.x, p.y - 4, 10, 'rgba(255,200,60,0.75)');
    } else if (tile.hasDesertTreasure) {
      drawIcon(ctx, 'gem', p.x, p.y - 4, 10, '#c4aa5a');
    }
  }

  // Gold claim indicator on unrevealed-gold tiles
  if (!tile.goldClaimed && tile.firstGold > 0) {
    ctx.save();
    ctx.font = '700 9px Cinzel, serif';
    ctx.fillStyle = 'rgba(196,170,90,0.5)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${tile.firstGold}`, p.x, p.y - HEX_SIZE * 0.45);
    ctx.restore();
  }

  if (tile.structure) drawStructure(ctx, tile, p);
}

// ── Structure icons ───────────────────────────
// All drawn upright — NO rotation applied
function drawStructure(ctx, tile, p) {
  const s = tile.structure;
  if (s.type === 'road') return; // roads drawn as lines separately
  const col   = PLAYER_COLORS[s.owner];
  const light = PLAYER_LIGHT[s.owner];

  switch (s.type) {
    case 'city':      drawCityIcon(ctx, p.x, p.y, col, light); break;
    case 'farm':      drawFarmIcon(ctx, p.x, p.y, col, light); break;
    case 'barracks':
    case 'barracks2':
    case 'barracks3': drawBarracksIcon(ctx, p.x, p.y, col, light, s.type); break;
  }
}

function drawCityIcon(ctx, x, y, col, light) {
  ctx.save();
  // Castle tower silhouette
  ctx.fillStyle = col + 'dd';
  ctx.strokeStyle = light;
  ctx.lineWidth = 1;
  // Base
  roundRect(ctx, x - 11, y - 10, 22, 18, 2); ctx.fill(); ctx.stroke();
  // Battlements (3 merlons)
  ctx.fillStyle = col + 'dd';
  for (let i = -1; i <= 1; i++) {
    roundRect(ctx, x + i * 7 - 3, y - 16, 6, 7, 1); ctx.fill(); ctx.stroke();
  }
  // Door arch
  ctx.beginPath();
  ctx.fillStyle = light + '55';
  ctx.arc(x, y + 4, 3.5, Math.PI, 0);
  ctx.lineTo(x + 3.5, y + 8);
  ctx.lineTo(x - 3.5, y + 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFarmIcon(ctx, x, y, col, light) {
  ctx.save();
  ctx.strokeStyle = light;
  ctx.fillStyle = col + 'cc';
  ctx.lineWidth = 1;
  // House body
  roundRect(ctx, x - 9, y - 4, 18, 13, 2); ctx.fill(); ctx.stroke();
  // Roof triangle
  ctx.beginPath();
  ctx.moveTo(x - 11, y - 4);
  ctx.lineTo(x, y - 14);
  ctx.lineTo(x + 11, y - 4);
  ctx.closePath();
  ctx.fillStyle = col + 'ee';
  ctx.fill(); ctx.stroke();
  // Small window
  ctx.fillStyle = light + '88';
  ctx.beginPath();
  ctx.arc(x, y + 1, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBarracksIcon(ctx, x, y, col, light, type) {
  ctx.save();
  ctx.fillStyle = col + 'cc';
  ctx.strokeStyle = light;
  ctx.lineWidth = 1;
  // Shield shape
  ctx.beginPath();
  ctx.moveTo(x, y - 13);
  ctx.lineTo(x + 10, y - 7);
  ctx.lineTo(x + 10, y + 3);
  ctx.quadraticCurveTo(x + 10, y + 12, x, y + 15);
  ctx.quadraticCurveTo(x - 10, y + 12, x - 10, y + 3);
  ctx.lineTo(x - 10, y - 7);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // Level pips
  const level = type === 'barracks' ? 1 : type === 'barracks2' ? 2 : 3;
  ctx.fillStyle = light;
  for (let i = 0; i < level; i++) {
    ctx.beginPath();
    ctx.arc(x + (i - (level-1)/2) * 5, y + 4, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ── Road lines ────────────────────────────────
function drawRoadLines(ctx, tile, tiles, cx, cy, rot) {
  const p = hexToPixel(tile.q, tile.r, cx, cy, rot);
  const owner = tile.structure.owner;
  [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]].forEach(([dq,dr]) => {
    const nt = tiles[hexKey(tile.q+dq, tile.r+dr)];
    if (!nt?.revealed || nt.structure?.type !== 'road' || nt.structure.owner !== owner) return;
    const np = hexToPixel(nt.q, nt.r, cx, cy, rot);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(np.x, np.y);
    ctx.strokeStyle = PLAYER_LIGHT[owner] + '77';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Road dot at center
    ctx.beginPath();
    ctx.arc((p.x+np.x)/2, (p.y+np.y)/2, 2, 0, Math.PI*2);
    ctx.fillStyle = PLAYER_LIGHT[owner] + '55';
    ctx.fill();
  });
}

// ── Unit ─────────────────────────────────────
function drawUnit(ctx, unit, cx, cy, rot, ui) {
  const p = hexToPixel(unit.q, unit.r, cx, cy, rot);
  const col   = PLAYER_COLORS[unit.owner];
  const light = PLAYER_LIGHT[unit.owner];
  const isSelected = ui?.selectedUnitId === unit.id;
  const hasMoved   = unit.movedThisTurn;
  const R = 15;

  // Selection pulse ring
  if (isSelected) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, R + 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Shadow
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + R + 2, R * 0.8, 4, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fill();

  // Body
  ctx.beginPath();
  ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
  ctx.fillStyle = hasMoved ? col + '66' : col;
  ctx.fill();
  ctx.strokeStyle = hasMoved ? light + '66' : light;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Unit icon — always upright
  drawUnitIcon(ctx, unit.type, p.x, p.y, hasMoved ? 0.45 : 1.0, light);

  // HP bar — below unit, always upright
  drawHPBar(ctx, p.x, p.y + R + 4, unit.hp, unit.maxhp, 28, 4);
}

// ── Unit icons (drawn upright via screen coords) ──
function drawUnitIcon(ctx, type, x, y, alpha, col) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (type) {
    case 'pawn': // Simple person silhouette
      // Head
      ctx.beginPath(); ctx.arc(x, y - 5, 3.5, 0, Math.PI * 2); ctx.fill();
      // Body
      ctx.beginPath();
      ctx.moveTo(x, y - 1.5);
      ctx.lineTo(x - 4, y + 6);
      ctx.moveTo(x, y - 1.5);
      ctx.lineTo(x + 4, y + 6);
      ctx.moveTo(x - 3, y + 1);
      ctx.lineTo(x + 3, y + 1);
      ctx.stroke();
      break;

    case 'spearman': // Person holding upward spear
      ctx.beginPath(); ctx.arc(x - 2, y - 5, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 2, y - 2); ctx.lineTo(x - 5, y + 5);
      ctx.moveTo(x - 2, y - 2); ctx.lineTo(x + 2, y + 5);
      ctx.moveTo(x - 4, y + 1); ctx.lineTo(x + 1, y + 1);
      ctx.stroke();
      // Spear
      ctx.beginPath();
      ctx.moveTo(x + 5, y - 9); ctx.lineTo(x + 5, y + 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 3, y - 7); ctx.lineTo(x + 5, y - 10); ctx.lineTo(x + 7, y - 7);
      ctx.closePath(); ctx.fill();
      break;

    case 'archer': // Person with bow
      ctx.beginPath(); ctx.arc(x, y - 6, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, y - 3); ctx.lineTo(x - 3, y + 4);
      ctx.moveTo(x, y - 3); ctx.lineTo(x + 3, y + 4);
      ctx.moveTo(x - 3, y - 1); ctx.lineTo(x + 3, y - 1);
      ctx.stroke();
      // Bow arc
      ctx.beginPath();
      ctx.arc(x + 8, y, 6, -Math.PI * 0.7, Math.PI * 0.7);
      ctx.stroke();
      // Bowstring
      ctx.beginPath();
      ctx.moveTo(x + 8, y - 5.5); ctx.lineTo(x + 5, y); ctx.lineTo(x + 8, y + 5.5);
      ctx.stroke();
      // Arrow
      ctx.beginPath();
      ctx.moveTo(x + 2, y); ctx.lineTo(x + 7, y);
      ctx.stroke();
      break;

    case 'knight': // Helmet shape
      ctx.beginPath();
      ctx.arc(x, y - 3, 6, Math.PI, 0);
      ctx.lineTo(x + 6, y + 5);
      ctx.lineTo(x + 2, y + 5);
      ctx.lineTo(x + 2, y + 1);
      ctx.lineTo(x - 2, y + 1);
      ctx.lineTo(x - 2, y + 5);
      ctx.lineTo(x - 6, y + 5);
      ctx.closePath();
      ctx.fill();
      // Visor slit
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.rect(x - 4, y - 4, 8, 2);
      ctx.fill();
      break;
  }
  ctx.restore();
}

function drawHPBar(ctx, x, y, hp, maxhp, w, h) {
  const pct = hp / maxhp;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(x - w/2, y, w, h);
  ctx.fillStyle = pct > 0.6 ? '#3a9a3a' : pct > 0.3 ? '#9a8a2a' : '#9a2a2a';
  ctx.fillRect(x - w/2, y, Math.max(0, w * pct), h);
}

// ── Placement hints ───────────────────────────
export function drawPlacementHints(ctx, state, viewerPid, camera, hoverKey) {
  const rot = viewerPid === 1 ? Math.PI : 0;
  const { cx, cy } = camera;
  // Only highlight tiles on the viewer's side
  const validR = viewerPid === 0
    ? (r) => r >= 0   // P1 south half
    : (r) => r <= 0;  // P2 north half

  for (const tile of Object.values(state.tiles)) {
    if (!tile.revealed || tile.structure) continue;
    if (!validR(tile.r)) continue;
    const key = hexKey(tile.q, tile.r);
    const p = hexToPixel(tile.q, tile.r, cx, cy, rot);
    const corners = hexCorners(p.x, p.y, HEX_SIZE - 1.5);
    ctx.beginPath();
    corners.forEach((c, i) => i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y));
    ctx.closePath();
    ctx.fillStyle = key === hoverKey ? 'rgba(196,170,90,0.28)' : 'rgba(196,170,90,0.09)';
    ctx.fill();
    ctx.strokeStyle = key === hoverKey ? 'rgba(196,170,90,0.7)' : 'rgba(196,170,90,0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

// ── Spawn popup (drawn above clicked city/barracks) ──
export function drawSpawnPopup(ctx, tile, cx, cy, rot, playerRes, barracksLevel) {
  const p = hexToPixel(tile.q, tile.r, cx, cy, rot);
  const units = ['pawn','spearman','archer','knight'];
  const tierNeeded = { pawn:0, spearman:1, archer:1, knight:2 };
  const costs = {
    pawn:     { food:1, gold:1 },
    spearman: { food:2, gold:2 },
    archer:   { food:2, gold:3 },
    knight:   { food:3, gold:4 },
  };
  const names = { pawn:'Pawn', spearman:'Spearman', archer:'Archer', knight:'Knight' };

  const itemH = 32, pad = 10, popW = 160;
  const popH  = units.length * itemH + pad * 2;
  const px    = p.x - popW / 2;
  const py    = p.y - HEX_SIZE - popH - 8;

  // Background
  ctx.save();
  ctx.fillStyle = '#111820ee';
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 0.5;
  roundRect(ctx, px, py, popW, popH, 6);
  ctx.fill(); ctx.stroke();

  units.forEach((type, i) => {
    const iy = py + pad + i * itemH;
    const locked = barracksLevel < (tierNeeded[type] + (tierNeeded[type] > 0 ? 1 : 0));
    const cost   = costs[type];
    const canAfford = (playerRes.food ?? 0) >= cost.food && (playerRes.gold ?? 0) >= cost.gold;
    const available = !locked && canAfford;

    // Hover row (stored in ui, not here — we just draw)
    ctx.fillStyle = available ? 'rgba(255,255,255,0.04)' : 'transparent';
    ctx.fillRect(px + 4, iy, popW - 8, itemH - 2);

    // Icon
    ctx.globalAlpha = available ? 1 : 0.35;
    ctx.fillStyle = available ? '#fff' : '#666';
    ctx.font = '700 11px Cinzel, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(names[type], px + pad + 20, iy + itemH/2 - 3);

    // Mini unit icon
    drawUnitIcon(ctx, type, px + pad + 8, iy + itemH/2 - 2, available ? 0.8 : 0.3, '#7ac4de');

    // Cost
    ctx.font = '10px Cinzel, serif';
    ctx.fillStyle = available ? '#c4aa5a' : '#555';
    ctx.textAlign = 'right';
    ctx.fillText(`${cost.food}F ${cost.gold}G`, px + popW - pad, iy + itemH/2 - 3);

    if (locked) {
      ctx.fillStyle = '#555';
      ctx.font = 'italic 9px Cinzel, serif';
      ctx.textAlign = 'center';
      ctx.fillText('barracks needed', px + popW/2, iy + itemH/2 + 9);
    }

    ctx.globalAlpha = 1;
  });

  ctx.restore();

  // Return hit zones so main.js can detect clicks
  return units.map((type, i) => ({
    type,
    x: px, y: py + pad + i * itemH,
    w: popW, h: itemH,
  }));
}

// ── Floating text ─────────────────────────────
export function drawFloaters(ctx, floaters) {
  floaters.forEach(f => {
    ctx.save();
    ctx.globalAlpha = f.alpha;
    ctx.font = '700 13px Cinzel, serif';
    ctx.fillStyle = f.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  });
}

// ── Small icon helpers ────────────────────────
function drawIcon(ctx, type, x, y, size, col) {
  ctx.save();
  ctx.fillStyle = col;
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  if (type === 'question') {
    ctx.font = `700 ${size + 4}px Cinzel, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x, y);
  } else if (type === 'gem') {
    ctx.font = `${size + 4}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◆', x, y);
  }
  ctx.restore();
}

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

export { drawUnitIcon, roundRect };
