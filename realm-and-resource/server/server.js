// ─────────────────────────────────────────────
// server/server.js  —  express + socket.io
// Room management + action routing
// ─────────────────────────────────────────────

const express   = require('express');
const http      = require('http');
const { Server }= require('socket.io');
const path      = require('path');

const gs = require('./gameState');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET','POST'] }
});

// Serve client files
app.use(express.static(path.join(__dirname, '../client')));

// ── Room store ───────────────────────────────
// rooms[code] = { code, state, sockets:[socketId|null, socketId|null] }
const rooms = {};

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = (n) => Array.from({length:n}, ()=>chars[Math.floor(Math.random()*chars.length)]).join('');
  return `${part(3)}-${part(3)}`;
}

function broadcast(room) {
  // Send full state to both players
  room.sockets.forEach((sid, pid) => {
    if (!sid) return;
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit('state', { state: room.state });
  });
}

function broadcastEvent(room, event) {
  room.sockets.forEach(sid => {
    if (!sid) return;
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit('event', event);
  });
}

// ── Connection ───────────────────────────────
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  let myRoom = null;
  let myPid  = null;

  // Host a new room
  socket.on('host_room', () => {
    let code;
    do { code = genCode(); } while (rooms[code]);

    const state = gs.createGame();
    rooms[code] = { code, state, sockets: [socket.id, null] };
    myRoom = rooms[code];
    myPid  = 0;

    socket.join(code);
    socket.emit('room_joined', { roomCode: code, playerId: 0 });
    console.log(`Room created: ${code}`);
  });

  // Join an existing room
  socket.on('join_room', ({ code }) => {
    const room = rooms[code];
    if (!room) { socket.emit('error_msg', { msg: `Room ${code} not found` }); return; }
    if (room.sockets[1]) { socket.emit('error_msg', { msg: 'Room is full' }); return; }

    room.sockets[1] = socket.id;
    myRoom = room;
    myPid  = 1;

    socket.join(code);
    socket.emit('room_joined', { roomCode: code, playerId: 1 });
    console.log(`Player 2 joined room: ${code}`);

    // Both players connected — send initial state
    broadcast(room);
  });

  // ── Action handlers ─────────────────────────
  function handle(action, data, fn) {
    socket.on(action, (payload) => {
      if (!myRoom) return;
      const result = fn(myRoom.state, myPid, payload);
      if (!result.ok) {
        socket.emit('error_msg', { msg: result.msg });
        return;
      }
      // Broadcast updated state
      broadcast(myRoom);
      // Broadcast each event
      (result.events || []).forEach(ev => broadcastEvent(myRoom, ev));
    });
  }

  handle('place_city',      null, (s,p,d) => gs.placeCityCenter(s,p,d.q,d.r));
  handle('move_unit',       null, (s,p,d) => gs.moveUnit(s,p,d.unitId,d.toQ,d.toR));
  handle('attack_unit',     null, (s,p,d) => gs.attackUnit(s,p,d.attackerId,d.defenderId));
  handle('attack_structure',null, (s,p,d) => gs.attackStructure(s,p,d.attackerId,d.tileQ,d.tileR));
  handle('build_structure', null, (s,p,d) => gs.buildStructure(s,p,d.type,d.q,d.r));
  handle('spawn_unit',      null, (s,p,d) => gs.spawnUnit(s,p,d.type,d.q,d.r));
  handle('end_turn',        null, (s,p)   => gs.endTurn(s,p));

  socket.on('disconnect', () => {
    console.log('Disconnected:', socket.id);
    if (myRoom) {
      const idx = myRoom.sockets.indexOf(socket.id);
      if (idx !== -1) myRoom.sockets[idx] = null;
      // Notify other player
      broadcastEvent(myRoom, { type: 'playerDisconnected', playerId: myPid });
      // Clean up empty rooms
      if (myRoom.sockets.every(s => !s)) {
        delete rooms[myRoom.code];
        console.log(`Room ${myRoom.code} closed`);
      }
    }
  });
});

// ── Start ─────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Realm & Resource server running on http://localhost:${PORT}`);
});
