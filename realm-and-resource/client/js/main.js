// ─────────────────────────────────────────────
// main.js  —  entry point, input, game loop
// ─────────────────────────────────────────────

import { hexKey, hexDistance, pixelToHex, hexToPixel, HEX_SIZE } from './map.js';
import { getReachableTiles, getAttackTiles, UNIT_DEFS } from './units.js';
import { drawGame, drawPlacementHints, drawFloaters } from './render.js';
import { FloaterManager, flashTurn, showWin, setInfo, updateHUD,
         updateSpawnMenu, showTooltip, hideTooltip, appendToLog, MODE, setMode } from './ui.js';
import { NetworkManager } from './network.js';

// ── State ─────────────────────────────────────
let gameState   = null;
let myPlayerId  = null; // set after joining room
let network     = null;
let canvas, ctx;
let camera      = { cx: 0, cy: 0 };

// Interaction state
let mode        = MODE.MOVE;
let selectedUnit = null;    // unit object
let moveTiles   = new Set();
let attackTiles = new Set();
let pendingBuild = null;    // structure type string
let pendingSpawn = null;    // unit type string
let hoverKey    = null;

// Camera drag
let dragging    = false;
let dragStart   = { x: 0, y: 0 };
let camStart    = { x: 0, y: 0 };

const floaters  = new FloaterManager();

// ── Boot ──────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  canvas = document.getElementById('game-canvas');
  ctx    = canvas.getContext('2d');

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  // Show lobby screen first
  showScreen('lobby');

  // Wire lobby buttons
  document.getElementById('btn-host').addEventListener('click', onHostClick);
  document.getElementById('btn-join').addEventListener('click', onJoinClick);

  // Wire game buttons
  document.getElementById('btn-move').addEventListener('click', () => pickMode(MODE.MOVE));
  document.getElementById('btn-build').addEventListener('click', toggleBuildMenu);
  document.getElementById('btn-spawn').addEventListener('click', toggleSpawnMenu);
  document.getElementById('btn-end-turn').addEventListener('click', onEndTurn);

  // Build menu items
  document.querySelectorAll('.build-item[data-build]').forEach(el => {
    el.addEventListener('click', () => selectBuild(el.dataset.build));
  });

  // Spawn menu items
  document.querySelectorAll('.spawn-item[data-spawn]').forEach(el => {
    el.addEventListener('click', () => selectSpawn(el.dataset.spawn));
  });

  // Canvas input
  canvas.addEventListener('click',     onCanvasClick);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('mouseup',   onMouseUp);
  canvas.addEventListener('mouseleave',() => { dragging = false; hideTooltip(); });
  canvas.addEventListener('contextmenu', onRightClick);
  canvas.addEventListener('wheel',     onWheel);

  // Game loop
  requestAnimationFrame(loop);
});

// ── Screens ───────────────────────────────────
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== name + '-screen'));
}

// ── Lobby ─────────────────────────────────────
async function onHostClick() {
  const url = document.getElementById('server-url').value.trim() || 'http://localhost:3000';
  await connectNetwork(url);
  network.hostRoom();
}

async function onJoinClick() {
  const url  = document.getElementById('server-url').value.trim() || 'http://localhost:3000';
  const code = document.getElementById('join-code').value.trim().toUpperCase();
  if (!code) { alert('Enter a room code'); return; }
  await connectNetwork(url);
  network.joinRoom(code);
}

async function connectNetwork(url) {
  network = new NetworkManager(onStateUpdate, onGameEvent, onNetworkError);
  try {
    await network.connect(url);
  } catch (e) {
    alert('Could not connect to server: ' + url);
    throw e;
  }

  network.socket.on('room_joined', ({ roomCode, playerId }) => {
    myPlayerId = playerId;
    document.getElementById('room-code-display').textContent = roomCode;
    showScreen('waiting');
    if (playerId === 0) {
      document.getElementById('waiting-msg').textContent = `Share code: ${roomCode} — waiting for opponent...`;
    } else {
      document.getElementById('waiting-msg').textContent = 'Joined! Waiting for game to start...';
    }
  });
}

// ── State updates from server ─────────────────
function onStateUpdate(state) {
  const wasNull = !gameState;
  gameState = state;

  if (state.phase === 'placement' || state.phase === 'game') {
    if (wasNull) {
      showScreen('game');
      camera.cx = canvas.width / 2;
      camera.cy = canvas.height / 2;
    }
    updateHUD(state, myPlayerId);
    updateSpawnMenu(state, myPlayerId);

    if (state.phase === 'game') {
      const isMyTurn = state.currentPlayer === myPlayerId;
      if (isMyTurn) {
        flashTurn(myPlayerId);
        setInfo('Your turn — select a unit or action');
      }
    }
  }

  if (state.phase === 'ended' && state.winner !== null) {
    showWin(state.winner);
  }

  // Sync log
  if (state.log?.length) {
    const last = state.log[state.log.length - 1];
    appendToLog(last);
  }
}

function onGameEvent(event) {
  const rot = myPlayerId === 1 ? Math.PI : 0;
  const pos  = (q, r) => {
    const p = hexToPixel(q, r, camera.cx, camera.cy, rot);
    return p;
  };

  switch (event.type) {
    case 'gold':
    case 'treasure':
      floaters.add(`+${event.amount} gold`, ...posArr(event.q, event.r), '#c4aa5a');
      break;
    case 'damage': {
      const p = pos(event.q, event.r);
      floaters.add(`-${event.amount} HP`, p.x, p.y, '#de7a7a');
      break;
    }
    case 'combat': {
      // Handled via state diff; floaters added in action handlers
      break;
    }
    case 'farmIncome': {
      floaters.add(`+${event.amount} gold (${event.roll}×${event.farmCount})`,
        canvas.width * (myPlayerId === 0 ? 0.2 : 0.8), 80, '#c4aa5a');
      break;
    }
    case 'gameWon':
      showWin(event.winner);
      break;
  }
}

function posArr(q, r) {
  const rot = myPlayerId === 1 ? Math.PI : 0;
  const p = hexToPixel(q, r, camera.cx, camera.cy, rot);
  return [p.x, p.y];
}

function onNetworkError(msg) {
  setInfo('⚠ ' + msg);
}

// ── Canvas input ──────────────────────────────
function onCanvasClick(e) {
  if (dragging) return;
  if (!gameState || gameState.phase === 'ended') return;
  if (myPlayerId === null) return;

  const rot = myPlayerId === 1 ? Math.PI : 0;
  const canvasY = e.clientY - canvas.getBoundingClientRect().top;
  const hex = pixelToHex(e.clientX, canvasY, camera.cx, camera.cy, rot);
  const key = hexKey(hex.q, hex.r);
  const tile = gameState.tiles[key];
  if (!tile) return;

  // ── Placement phase ──
  if (gameState.phase === 'placement') {
    if (gameState.placementTurn !== myPlayerId) {
      setInfo("Waiting for opponent to place their city...");
      return;
    }
    if (!tile.revealed || tile.structure) return;
    network.placeCityCenter(hex.q, hex.r);
    return;
  }

  if (gameState.currentPlayer !== myPlayerId) {
    setInfo("It's your opponent's turn");
    return;
  }

  // ── Build mode ──
  if (mode === MODE.BUILD && pendingBuild) {
    network.buildStructure(pendingBuild, hex.q, hex.r);
    pendingBuild = null;
    pickMode(MODE.MOVE);
    return;
  }

  // ── Spawn mode ──
  if (mode === MODE.SPAWN && pendingSpawn) {
    network.spawnUnit(pendingSpawn, hex.q, hex.r);
    pendingSpawn = null;
    pickMode(MODE.MOVE);
    return;
  }

  // ── Move mode ──
  if (mode === MODE.MOVE) {
    const clickedUnit = gameState.units.find(u => u.q === hex.q && u.r === hex.r);

    // Clicking own unit — select it
    if (clickedUnit && clickedUnit.owner === myPlayerId && !clickedUnit.movedThisTurn) {
      selectUnit(clickedUnit);
      return;
    }

    // Clicking enemy unit with selection — attack
    if (selectedUnit && clickedUnit && clickedUnit.owner !== myPlayerId) {
      if (attackTiles.has(key)) {
        network.attackUnit(selectedUnit.id, clickedUnit.id);
      } else {
        setInfo('Out of attack range');
      }
      clearSelection();
      return;
    }

    // Clicking enemy city with adjacent unit — attack structure
    if (selectedUnit && tile.structure?.type === 'city' && tile.structure.owner !== myPlayerId) {
      network.attackStructure(selectedUnit.id, hex.q, hex.r);
      clearSelection();
      return;
    }

    // Clicking reachable tile — move
    if (selectedUnit && moveTiles.has(key)) {
      network.moveUnit(selectedUnit.id, hex.q, hex.r);
      clearSelection();
      return;
    }

    // Deselect
    clearSelection();
  }
}

function onMouseMove(e) {
  const rect = canvas.getBoundingClientRect();
  const canvasY = e.clientY - rect.top;

  // Camera drag
  if (dragging) {
    camera.cx = camStart.x + (e.clientX - dragStart.x);
    camera.cy = camStart.y + (e.clientY - dragStart.y);
    return;
  }

  // Hover tooltip
  if (gameState) {
    const rot = myPlayerId === 1 ? Math.PI : 0;
    const hex = pixelToHex(e.clientX, canvasY, camera.cx, camera.cy, rot);
    const key = hexKey(hex.q, hex.r);
    if (key !== hoverKey) {
      hoverKey = key;
      const tile = gameState?.tiles[key];
      const unit = gameState?.units.find(u => u.q === hex.q && u.r === hex.r);
      showTooltip(e, tile, unit);
    }
  }
}

function onMouseDown(e) {
  if (e.button === 1 || e.button === 2) {
    dragging = true;
    dragStart = { x: e.clientX, y: e.clientY };
    camStart  = { ...camera };
  }
}

function onMouseUp() { dragging = false; }

function onRightClick(e) {
  e.preventDefault();
  clearSelection();
  pendingBuild = null;
  pendingSpawn = null;
  pickMode(MODE.MOVE);
}

function onWheel(e) {
  camera.cx -= e.deltaX * 0.4;
  camera.cy -= e.deltaY * 0.4;
}

// ── Unit selection ────────────────────────────
function selectUnit(unit) {
  selectedUnit = unit;
  if (gameState) {
    moveTiles   = getReachableTiles(unit, gameState.tiles, gameState.units);
    attackTiles = getAttackTiles(unit, gameState.tiles, gameState.units);
  }
  setInfo(`${UNIT_DEFS[unit.type].name} selected — click to move or attack`);
}

function clearSelection() {
  selectedUnit = null;
  moveTiles    = new Set();
  attackTiles  = new Set();
}

// ── Mode & menus ──────────────────────────────
function pickMode(m) {
  mode = m;
  setMode(m);
  if (m !== MODE.BUILD) pendingBuild = null;
  if (m !== MODE.SPAWN) pendingSpawn = null;
  if (m !== MODE.MOVE)  clearSelection();
}

function toggleBuildMenu() {
  const m = document.getElementById('buildMenu');
  const open = !m.classList.contains('open');
  document.getElementById('spawnMenu')?.classList.remove('open');
  m.classList.toggle('open', open);
  if (open) pickMode(MODE.BUILD);
}

function toggleSpawnMenu() {
  const m = document.getElementById('spawnMenu');
  const open = !m.classList.contains('open');
  document.getElementById('buildMenu')?.classList.remove('open');
  m.classList.toggle('open', open);
  if (open) pickMode(MODE.SPAWN);
}

function selectBuild(type) {
  pendingBuild = type;
  document.getElementById('buildMenu')?.classList.remove('open');
  setInfo(`Click a revealed tile to build — right-click to cancel`);
}

function selectSpawn(type) {
  pendingSpawn = type;
  document.getElementById('spawnMenu')?.classList.remove('open');
  setInfo(`Click your City or Barracks to spawn ${UNIT_DEFS[type].name}`);
}

function onEndTurn() {
  if (!gameState || gameState.currentPlayer !== myPlayerId) return;
  clearSelection();
  pickMode(MODE.MOVE);
  network.endTurn();
}

// ── Resize ────────────────────────────────────
function resizeCanvas() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight - 56 - 52; // minus HUD + bottom bar
  if (camera.cx === 0) {
    camera.cx = canvas.width  / 2;
    camera.cy = canvas.height / 2;
  }
}

// ── Game loop ─────────────────────────────────
function loop() {
  floaters.tick();

  if (gameState && ctx) {
    const rot = (myPlayerId ?? 0) === 1 ? Math.PI : 0;
    const ui = {
      selectedUnitId: selectedUnit?.id ?? null,
      moveTiles,
      attackTiles,
    };

    drawGame(ctx, gameState, myPlayerId ?? 0, camera, ui);

    if (gameState.phase === 'placement') {
      drawPlacementHints(ctx, gameState, myPlayerId ?? 0, camera, hoverKey);
    }

    drawFloaters(ctx, floaters.floaters);
  }

  requestAnimationFrame(loop);
}
