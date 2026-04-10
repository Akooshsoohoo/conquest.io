// ─────────────────────────────────────────────
// ui.js  —  HUD, menus, tooltips, floaters
// ─────────────────────────────────────────────

import { UNIT_DEFS, BARRACKS_UNLOCK } from './units.js';
import { STRUCTURE_DEFS } from './game.js';
import { TERRAIN } from './map.js';

// ── Mode ─────────────────────────────────────
export const MODE = { MOVE: 'move', BUILD: 'build', SPAWN: 'spawn' };

export function setMode(mode, state) {
  document.querySelectorAll('.bar-btn[data-mode]').forEach(b => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
  document.getElementById('buildMenu')?.classList.remove('open');
  document.getElementById('spawnMenu')?.classList.remove('open');
}

// ── HUD ──────────────────────────────────────
export function updateHUD(state, viewerPid) {
  if (!state) return;
  const p = state.players[viewerPid];
  const isMyTurn = state.currentPlayer === viewerPid;

  setRes('gold', p.resources.gold ?? 0);
  setRes('wood', p.resources.wood ?? 0);
  setRes('food', p.resources.food ?? 0);

  const turnEl = document.getElementById('hud-turn');
  if (turnEl) {
    turnEl.textContent = isMyTurn
      ? `Your Turn  ·  ${state.actionsLeft} action${state.actionsLeft !== 1 ? 's' : ''} left`
      : `Opponent's Turn`;
    turnEl.className = 'hud-turn ' + (isMyTurn ? 'my-turn' : 'opp-turn');
  }

  // Dim action buttons if not your turn
  document.querySelectorAll('.bar-btn').forEach(b => {
    b.disabled = !isMyTurn;
  });

  const endBtn = document.getElementById('btn-end-turn');
  if (endBtn) endBtn.disabled = !isMyTurn;
}

function setRes(type, val) {
  const el = document.getElementById(`res-${type}`);
  if (el) el.textContent = val;
}

// ── Spawn menu availability ───────────────────
export function updateSpawnMenu(state, viewerPid) {
  const p = state.players[viewerPid];
  Object.keys(UNIT_DEFS).forEach(type => {
    const el = document.getElementById(`spawn-${type}`);
    if (!el) return;
    const tierNeeded = BARRACKS_UNLOCK[type];
    const levelNeeded = tierNeeded + (tierNeeded > 0 ? 1 : 0);
    const canAfford = Object.entries(UNIT_DEFS[type].cost)
      .every(([r, a]) => (p.resources[r] ?? 0) >= a);
    const hasLevel = p.barracksLevel >= levelNeeded;
    el.classList.toggle('disabled', !hasLevel);
    el.querySelector('.item-lock')?.remove();
    if (!hasLevel) {
      const lock = document.createElement('span');
      lock.className = 'item-lock';
      lock.textContent = `Barracks ${levelNeeded} needed`;
      el.appendChild(lock);
    }
  });
}

// ── Tooltip ───────────────────────────────────
let tooltipTimeout;
export function showTooltip(e, tile, unitOnTile, canvasOffsetY = 56) {
  const tt = document.getElementById('tooltip');
  if (!tt || !tile) { hideTooltip(); return; }

  clearTimeout(tooltipTimeout);

  let html = '';
  if (!tile.revealed) {
    html = `<div class="tt-title">Fog of War</div><div class="tt-row">Move a unit here to reveal</div>`;
  } else {
    const t = TERRAIN[tile.terrain];
    html = `<div class="tt-title">${t?.label ?? tile.terrain}</div>`;
    if (t?.yields?.wood)  html += `<div class="tt-row">Yields 1 wood / turn (unit present)</div>`;
    if (t?.yields?.food)  html += `<div class="tt-row">Yields 1 food / turn (unit present)</div>`;
    if (t?.defBonus)      html += `<div class="tt-row">+${t.defBonus} defense bonus</div>`;
    if (t?.damagesUnit)   html += `<div class="tt-row warn">Damages units each turn</div>`;
    if (tile.structure) {
      const sd = STRUCTURE_DEFS[tile.structure.type];
      html += `<div class="tt-row">Structure: <b>${sd?.name ?? tile.structure.type}</b> (P${tile.structure.owner+1})</div>`;
    }
    if (!tile.goldClaimed && tile.firstGold > 0) {
      html += `<div class="tt-row gold">First unit here claims ${tile.firstGold} gold</div>`;
    }
    if (unitOnTile) {
      const ud = UNIT_DEFS[unitOnTile.type];
      html += `<hr><div class="tt-title">${ud.name} (P${unitOnTile.owner+1})</div>`;
      html += `<div class="tt-row">HP ${unitOnTile.hp}/${unitOnTile.maxhp}  ·  ATK ${ud.atk}  ·  MOV ${ud.move}  ·  RNG ${ud.range}</div>`;
      html += `<div class="tt-row">${ud.desc}</div>`;
    }
  }

  tt.innerHTML = html;
  tt.style.left = (e.clientX + 14) + 'px';
  tt.style.top  = (e.clientY - 10) + 'px';
  tt.classList.add('visible');
}

export function hideTooltip() {
  clearTimeout(tooltipTimeout);
  tooltipTimeout = setTimeout(() => {
    document.getElementById('tooltip')?.classList.remove('visible');
  }, 80);
}

// ── Info bar ─────────────────────────────────
export function setInfo(msg) {
  const el = document.getElementById('info-panel');
  if (el) el.textContent = msg;
}

// ── Floating text ─────────────────────────────
export class FloaterManager {
  constructor() { this.floaters = []; }

  add(text, x, y, color = '#c4aa5a') {
    this.floaters.push({ text, x, y, color, alpha: 1, vy: -0.8, life: 80 });
  }

  tick() {
    this.floaters = this.floaters.filter(f => f.life > 0);
    this.floaters.forEach(f => {
      f.y  += f.vy;
      f.vy *= 0.97;
      f.life--;
      f.alpha = Math.min(1, f.life / 20);
    });
  }
}

// ── Turn flash ───────────────────────────────
export function flashTurn(pid) {
  const el = document.getElementById('turn-flash');
  const inner = document.getElementById('turn-flash-inner');
  if (!el || !inner) return;
  inner.textContent = `Player ${pid + 1}'s Turn`;
  inner.className = 'turn-flash-inner p' + (pid + 1);
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

// ── Win screen ────────────────────────────────
export function showWin(winnerId) {
  const modal = document.getElementById('win-modal');
  const title = document.getElementById('win-title');
  const sub   = document.getElementById('win-sub');
  if (!modal) return;
  title.textContent = `Player ${winnerId + 1} Wins!`;
  sub.textContent   = 'The enemy city has fallen.';
  modal.classList.add('open');
}

// ── Log ──────────────────────────────────────
export function appendToLog(msg) {
  const el = document.getElementById('game-log');
  if (!el) return;
  const line = document.createElement('div');
  line.className = 'log-line';
  line.textContent = msg;
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
  // Keep at most 30 lines
  while (el.children.length > 30) el.removeChild(el.firstChild);
}
