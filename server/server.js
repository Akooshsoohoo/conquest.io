// ─────────────────────────────────────────────
// server/server.js  —  express + socket.io
// ─────────────────────────────────────────────

const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const path       = require('path');
const gs         = require('./gameState');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*', methods: ['GET','POST'] } });

app.use(express.static(path.join(__dirname, '../client')));

const rooms = {};

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = (n) => Array.from({length:n}, () => chars[Math.floor(Math.random()*chars.length)]).join('');
  return `${part(3)}-${part(3)}`;
}

// Build a state view for a specific player:
// - During placement: only show tiles that are revealedFor that player
// - After placement: show all revealed tiles (shared fog)
function stateForPlayer(state, pid, room) {
  const playersConnected = room ? room.sockets.filter(Boolean).length : 2;
  if (state.phase === 'game' || state.phase === 'ended') return { ...state, playersConnected };

  // Placement phase — each player only sees their own starting edge
  const maskedTiles = {};
  for (const [key, tile] of Object.entries(state.tiles)) {
    const canSee = tile.revealed || tile.revealedFor?.[pid];
    if (canSee) {
      // Send as revealed:true so client renders terrain normally
      maskedTiles[key] = { ...tile, revealed: true, revealedFor: undefined };
    } else {
      // Fog tile — no terrain info leaked
      maskedTiles[key] = { q: tile.q, r: tile.r, revealed: false, structure: null };
    }
  }
  return { ...state, tiles: maskedTiles, playersConnected };
}

function broadcast(room) {
  room.sockets.forEach((sid, pid) => {
    if (!sid) return;
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit('state', { state: stateForPlayer(room.state, pid, room) });
  });
}

function broadcastEvent(room, event) {
  room.sockets.forEach(sid => {
    if (!sid) return;
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit('event', event);
  });
}

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  let myRoom = null;
  let myPid  = null;

  socket.on('host_room', () => {
    let code;
    do { code = genCode(); } while (rooms[code]);
    const state = gs.createGame();
    rooms[code] = { code, state, sockets: [socket.id, null] };
    myRoom = rooms[code];
    myPid  = 0;
    socket.join(code);
    socket.emit('room_joined', { roomCode: code, playerId: 0 });
    // Send initial state so P1 sees their starting tiles immediately
    socket.emit('state', { state: stateForPlayer(state, 0, rooms[code]) });
    console.log(`Room created: ${code}`);
  });

  socket.on('join_room', ({ code }) => {
    const room = rooms[code];
    if (!room)            { socket.emit('error_msg', { msg: `Room ${code} not found` }); return; }
    if (room.sockets[1])  { socket.emit('error_msg', { msg: 'Room is full' }); return; }
    room.sockets[1] = socket.id;
    myRoom = room;
    myPid  = 1;
    socket.join(code);
    socket.emit('room_joined', { roomCode: code, playerId: 1 });
    console.log(`Player 2 joined: ${code}`);
    broadcast(room);
  });

  function handle(event, fn) {
    socket.on(event, (payload) => {
      if (!myRoom) return;
      const result = fn(myRoom.state, myPid, payload);
      if (!result.ok) { socket.emit('error_msg', { msg: result.msg }); return; }
      broadcast(myRoom);
      (result.events || []).forEach(ev => broadcastEvent(myRoom, ev));
    });
  }

  handle('place_city',       (s,p,d) => gs.placeCityCenter(s, p, d.q, d.r));
  handle('move_unit',        (s,p,d) => gs.moveUnit(s, p, d.unitId, d.toQ, d.toR));
  handle('attack_unit',      (s,p,d) => gs.attackUnit(s, p, d.attackerId, d.defenderId));
  handle('attack_structure', (s,p,d) => gs.attackStructure(s, p, d.attackerId, d.tileQ, d.tileR));
  handle('build_structure',  (s,p,d) => gs.buildStructure(s, p, d.type, d.q, d.r));
  handle('spawn_unit',       (s,p,d) => gs.spawnUnit(s, p, d.type, d.q, d.r));
  handle('end_turn',         (s,p)   => gs.endTurn(s, p));

  socket.on('disconnect', () => {
    console.log('Disconnected:', socket.id);
    if (myRoom) {
      const idx = myRoom.sockets.indexOf(socket.id);
      if (idx !== -1) myRoom.sockets[idx] = null;
      broadcastEvent(myRoom, { type: 'playerDisconnected', playerId: myPid });
      if (myRoom.sockets.every(s => !s)) { delete rooms[myRoom.code]; console.log(`Room ${myRoom.code} closed`); }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
