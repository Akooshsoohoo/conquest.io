// ─────────────────────────────────────────────
// main.js  —  entry point, input, game loop
// ─────────────────────────────────────────────

import { hexKey, pixelToHex, hexToPixel, HEX_SIZE } from './map.js';
import { getReachableTiles, getAttackTiles, UNIT_DEFS } from './units.js';
import { drawGame, drawPlacementHints, drawFloaters, drawSpawnPopup } from './render.js';
import { FloaterManager, flashTurn, showWin, setInfo, updateHUD,
         appendToLog, hideTooltip, showTooltip } from './ui.js';
import { NetworkManager } from './network.js';

// ── State ─────────────────────────────────────
let gameState  = null;
let myPlayerId = null;
let network    = null;
let canvas, ctx;
let camera     = { cx: 0, cy: 0 };

// Selection
let selectedUnit  = null;
let moveTiles     = new Set();
let attackTiles   = new Set();

// Build (bottom bar)
let pendingBuild  = null;   // structure type string

// Spawn popup
let spawnPopupTile    = null;   // tile object where popup is shown
let spawnPopupHitZones = [];    // [{type,x,y,w,h}]

// Camera drag
let dragging   = false;
let dragStart  = { x: 0, y: 0 };
let camStart   = { x: 0, y: 0 };
let hoverKey   = null;

const floaters = new FloaterManager();

// ── Boot ──────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  canvas = document.getElementById('game-canvas');
  ctx    = canvas.getContext('2d');

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  showScreen('lobby');

  document.getElementById('btn-host').addEventListener('click', onHostClick);
  document.getElementById('btn-join').addEventListener('click', onJoinClick);
  document.getElementById('btn-end-turn').addEventListener('click', onEndTurn);

  // Build buttons in bottom bar
  document.querySelectorAll('.build-btn[data-build]').forEach(el => {
    el.addEventListener('click', () => selectBuild(el.dataset.build));
  });

  canvas.addEventListener('click',      onCanvasClick);
  canvas.addEventListener('mousemove',  onMouseMove);
  canvas.addEventListener('mousedown',  onMouseDown);
  canvas.addEventListener('mouseup',    () => { dragging = false; });
  canvas.addEventListener('mouseleave', () => { dragging = false; hideTooltip(); });
  canvas.addEventListener('contextmenu', onRightClick);
  canvas.addEventListener('wheel',      e => { camera.cx -= e.deltaX * 0.4; camera.cy -= e.deltaY * 0.4; });

  requestAnimationFrame(loop);
});

// ── Screens ───────────────────────────────────
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== name + '-screen'));
}

// ── Lobby ─────────────────────────────────────
function setLobbyStatus(msg, isError = false) {
  const el = document.getElementById('lobby-status');
  if (el) { el.textContent = msg; el.style.color = isError ? 'var(--p2l)' : 'var(--text2)'; }
}

async function onHostClick() {
  const url = document.getElementById('server-url').value.trim() || 'http://localhost:3000';
  const btn = document.getElementById('btn-host');
  btn.disabled = true;
  setLobbyStatus('Connecting to server...');
  try {
    await connectNetwork(url);
    setLobbyStatus('Connected — creating room...');
    network.hostRoom();
  } catch (e) {
    setLobbyStatus('Could not connect to ' + url + ' — is the server running?', true);
    btn.disabled = false;
  }
}

async function onJoinClick() {
  const url  = document.getElementById('server-url').value.trim() || 'http://localhost:3000';
  const code = document.getElementById('join-code').value.trim().toUpperCase();
  if (!code) { alert('Enter a room code'); return; }
  const btn = document.getElementById('btn-join');
  btn.disabled = true;
  setLobbyStatus('Connecting...');
  try {
    await connectNetwork(url);
    setLobbyStatus('Connected — joining ' + code + '...');
    network.joinRoom(code);
  } catch (e) {
    setLobbyStatus('Could not connect to ' + url + ' — is the server running?', true);
    btn.disabled = false;
  }
}

async function connectNetwork(url) {
  network = new NetworkManager(onStateUpdate, onGameEvent, onNetworkError);
  await network.connect(url);

  network.socket.on('room_joined', ({ roomCode, playerId }) => {
    myPlayerId = playerId;
    document.getElementById('room-code-display').textContent = roomCode;
    showScreen('waiting');
    document.getElementById('waiting-msg').textContent = playerId === 0
      ? `Share this code with your opponent: ${roomCode}`
      : 'Joined! Waiting for host to start...';
  });

  network.socket.on('error_msg', ({ msg }) => {
    setLobbyStatus(msg, true);
    document.getElementById('btn-host').disabled = false;
    document.getElementById('btn-join').disabled = false;
  });
}

// ── Network callbacks ─────────────────────────
function onStateUpdate(state) {
  const wasNull = !gameState;
  const prevPhase = gameState?.phase;
  const prevConnected = gameState?.playersConnected ?? 0;
  const prevTurn = gameState?.turn ?? 0;
  gameState = state;

  if (state.phase === 'placement' || state.phase === 'game') {
    if (state.playersConnected >= 2 && prevConnected < 2) {
      // Both players now present — enter game screen
      showScreen('game');
      camera.cx = canvas.width / 2;
      camera.cy = canvas.height / 2;
    }
    updateHUD(state, myPlayerId);
    updateBuildBar(state, myPlayerId);

    if (state.phase === 'placement') {
      if (state.placementTurn === myPlayerId) {
        setInfo('Place your City Center on a highlighted tile');
      } else if (state.placementTurn > myPlayerId) {
        setInfo('Waiting for opponent to place their city...');
      } else {
        setInfo('Waiting for opponent to connect...');
      }
    } else if (state.phase === 'game') {
      const isMyTurn = state.currentPlayer === myPlayerId;
      if (isMyTurn && (!prevPhase || prevPhase !== 'game' || state.turn !== prevTurn)) {
        flashTurn(myPlayerId);
      }
      if (isMyTurn) setInfo('Your turn — click a unit to move, or use build buttons below');
      else setInfo("Opponent's turn");
    }
  }

  if (state.phase === 'ended' && state.winner !== null) showWin(state.winner);
  if (state.log?.length) appendToLog(state.log[state.log.length - 1]);
}

function onGameEvent(event) {
  switch (event.type) {
    case 'gold':
    case 'treasure':
      floaters.add(`+${event.amount} gold`, ...pixelPos(event.q, event.r), '#c4aa5a'); break;
    case 'damage':
      floaters.add(`-${event.amount} HP`, ...pixelPos(event.q, event.r), '#de7a7a'); break;
    case 'farmIncome':
      floaters.add(`+${event.amount}g (${event.roll}×${event.farmCount} farms)`,
        canvas.width * 0.5, 40, '#c4aa5a'); break;
    case 'gameWon':
      showWin(event.winner); break;
  }
}

function pixelPos(q, r) {
  const rot = myPlayerId === 1 ? Math.PI : 0;
  const p = hexToPixel(q, r, camera.cx, camera.cy, rot);
  return [p.x, p.y];
}

function onNetworkError(msg) { setInfo('⚠ ' + msg); }

// ── Canvas input ──────────────────────────────
function onCanvasClick(e) {
  if (dragging) return;
  if (!gameState || gameState.phase === 'ended') return;
  if (myPlayerId === null) return;

  const rot = myPlayerId === 1 ? Math.PI : 0;
  const rect = canvas.getBoundingClientRect();
  const cx = e.clientX, cy = e.clientY - rect.top;
  const hex  = pixelToHex(cx, cy, camera.cx, camera.cy, rot);
  const key  = hexKey(hex.q, hex.r);
  const tile = gameState?.tiles[key];

  // ── Check spawn popup hit zones first ──
  if (spawnPopupTile && spawnPopupHitZones.length) {
    for (const zone of spawnPopupHitZones) {
      if (cx >= zone.x && cx <= zone.x + zone.w && cy >= zone.y && cy <= zone.y + zone.h) {
        network.spawnUnit(zone.type, spawnPopupTile.q, spawnPopupTile.r);
        closeSpawnPopup();
        return;
      }
    }
    // Click outside popup — close it
    closeSpawnPopup();
    return;
  }

  // ── Placement phase ──
  if (gameState.phase === 'placement') {
    if (gameState.placementTurn !== myPlayerId) { setInfo('Waiting for opponent...'); return; }
    if (!tile) return;
    const onMySide = myPlayerId === 0 ? tile.r >= 0 : tile.r <= 0;
    if (!tile.revealed || tile.structure || !onMySide) return;
    network.placeCityCenter(hex.q, hex.r);
    return;
  }

  if (gameState.currentPlayer !== myPlayerId) { setInfo("It's your opponent's turn"); return; }
  if (!tile) return;

  // ── Pending build — place structure ──
  if (pendingBuild) {
    network.buildStructure(pendingBuild, hex.q, hex.r);
    pendingBuild = null;
    clearBuildHighlight();
    setInfo('Your turn');
    return;
  }

  // ── Click a tile ──
  const clickedUnit = gameState.units.find(u => u.q === hex.q && u.r === hex.r);

  // Own unit — select for move/attack, or if it's a city/barracks open spawn popup
  if (clickedUnit?.owner === myPlayerId && !clickedUnit.movedThisTurn) {
    clearSelection();
    selectUnit(clickedUnit);
    return;
  }

  // Own city or barracks — open spawn popup
  if (tile.structure?.owner === myPlayerId &&
      (tile.structure.type === 'city' || tile.structure.type.startsWith('barracks'))) {
    if (selectedUnit) { clearSelection(); }
    openSpawnPopup(tile);
    return;
  }

  // Move to reachable empty tile
  if (selectedUnit && moveTiles.has(key) && !clickedUnit) {
    network.moveUnit(selectedUnit.id, hex.q, hex.r);
    clearSelection();
    return;
  }

  // Attack enemy unit
  if (selectedUnit && clickedUnit && clickedUnit.owner !== myPlayerId) {
    if (attackTiles.has(key)) {
      network.attackUnit(selectedUnit.id, clickedUnit.id);
    } else {
      setInfo('Out of attack range');
    }
    clearSelection();
    return;
  }

  // Attack enemy city
  if (selectedUnit && tile.structure?.type === 'city' && tile.structure.owner !== myPlayerId) {
    network.attackStructure(selectedUnit.id, hex.q, hex.r);
    clearSelection();
    return;
  }

  clearSelection();
}

function onMouseMove(e) {
  const rect = canvas.getBoundingClientRect();
  const cy = e.clientY - rect.top;

  if (dragging) {
    camera.cx = camStart.x + (e.clientX - dragStart.x);
    camera.cy = camStart.y + (e.clientY - dragStart.y);
    return;
  }

  if (gameState) {
    const rot = myPlayerId === 1 ? Math.PI : 0;
    const hex = pixelToHex(e.clientX, cy, camera.cx, camera.cy, rot);
    const key = hexKey(hex.q, hex.r);
    if (key !== hoverKey) {
      hoverKey = key;
      const tile = gameState?.tiles[key];
      const unit = gameState?.units.find(u => u.q === hex.q && u.r === hex.r);
      if (tile?.revealed) showTooltip(e, tile, unit);
      else hideTooltip();
    }
  }
}

function onMouseDown(e) {
  if (e.button === 1 || e.button === 2) {
    dragging  = true;
    dragStart = { x: e.clientX, y: e.clientY };
    camStart  = { ...camera };
  }
}

function onRightClick(e) {
  e.preventDefault();
  clearSelection();
  pendingBuild = null;
  clearBuildHighlight();
  closeSpawnPopup();
}

// ── Selection ─────────────────────────────────
function selectUnit(unit) {
  selectedUnit = unit;
  moveTiles   = getReachableTiles(unit, gameState.tiles, gameState.units);
  attackTiles = getAttackTiles(unit, gameState.tiles, gameState.units);
  setInfo(`${UNIT_DEFS[unit.type].name} — click a tile to move, enemy to attack`);
}

function clearSelection() {
  selectedUnit = null;
  moveTiles    = new Set();
  attackTiles  = new Set();
}

// ── Spawn popup ───────────────────────────────
function openSpawnPopup(tile) {
  spawnPopupTile = tile;
  setInfo('Select a unit to spawn — right-click to cancel');
}

function closeSpawnPopup() {
  spawnPopupTile     = null;
  spawnPopupHitZones = [];
}

// ── Build (bottom bar) ────────────────────────
function selectBuild(type) {
  pendingBuild = type;
  clearBuildHighlight();
  document.querySelector(`.build-btn[data-build="${type}"]`)?.classList.add('active');
  setInfo(`Click a revealed tile to place — right-click to cancel`);
}

function clearBuildHighlight() {
  document.querySelectorAll('.build-btn').forEach(b => b.classList.remove('active'));
}

function updateBuildBar(state, pid) {
  const p = state.players[pid];
  const isMyTurn = state.currentPlayer === pid && state.phase === 'game';
  document.querySelectorAll('.build-btn').forEach(btn => {
    btn.disabled = !isMyTurn;
  });
  document.getElementById('btn-end-turn').disabled = !isMyTurn;
}

// ── Turn ──────────────────────────────────────
function onEndTurn() {
  if (!gameState || gameState.currentPlayer !== myPlayerId) return;
  clearSelection();
  closeSpawnPopup();
  pendingBuild = null;
  clearBuildHighlight();
  network.endTurn();
}

// ── Resize ────────────────────────────────────
function resizeCanvas() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight - 56 - 52;
  if (!camera.cx) { camera.cx = canvas.width / 2; camera.cy = canvas.height / 2; }
}

// ── Loop ──────────────────────────────────────
function loop() {
  floaters.tick();

  if (gameState && ctx) {
    const pid = myPlayerId ?? 0;
    const rot = pid === 1 ? Math.PI : 0;
    const p   = gameState.players[pid];

    const ui = {
      selectedUnitId: selectedUnit?.id ?? null,
      moveTiles,
      attackTiles,
      buildTile: pendingBuild ? hoverKey : null,
    };

    drawGame(ctx, gameState, pid, camera, ui);

    if (gameState.phase === 'placement') {
      drawPlacementHints(ctx, gameState, pid, camera, hoverKey);
    }

    // Spawn popup
    if (spawnPopupTile && gameState.phase === 'game') {
      spawnPopupHitZones = drawSpawnPopup(
        ctx, spawnPopupTile,
        camera.cx, camera.cy, rot,
        p.resources, p.barracksLevel
      );
    }

    drawFloaters(ctx, floaters.floaters);
  }

  requestAnimationFrame(loop);
}
