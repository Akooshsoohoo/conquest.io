// ─────────────────────────────────────────────
// network.js  —  socket.io client, room + action sync
// socket.io is loaded via <script> tag in index.html
// so `io` is available as a global
// ─────────────────────────────────────────────

export class NetworkManager {
  constructor(onStateUpdate, onEvent, onError) {
    this.socket = null;
    this.roomCode = null;
    this.myPlayerId = null;
    this.onStateUpdate = onStateUpdate;
    this.onEvent = onEvent;
    this.onError = onError;
    this.connected = false;
  }

  connect(serverUrl) {
    return new Promise((resolve, reject) => {
      if (typeof io === 'undefined') {
        reject(new Error('socket.io not loaded — make sure the server is running'));
        return;
      }
      this.socket = io(serverUrl);
      this._attachListeners();
      const timeout = setTimeout(() => {
        reject(new Error('Connection timed out — is the server running?'));
      }, 5000);
      this.socket.on('connect', () => {
        clearTimeout(timeout);
        this.connected = true;
        resolve();
      });
      this.socket.on('connect_error', (e) => {
        clearTimeout(timeout);
        reject(e);
      });
    });
  }

  _attachListeners() {
    const s = this.socket;
    s.on('state',      ({ state }) => this.onStateUpdate(state));
    s.on('event',      (event)     => this.onEvent(event));
    s.on('error_msg',  ({ msg })   => this.onError(msg));
    s.on('room_joined',({ roomCode, playerId }) => {
      this.roomCode = roomCode;
      this.myPlayerId = playerId;
    });
    s.on('disconnect', () => {
      this.connected = false;
      this.onError('Disconnected from server');
    });
  }

  hostRoom() { this.socket.emit('host_room'); }
  joinRoom(code) { this.socket.emit('join_room', { code: code.toUpperCase() }); }

  placeCityCenter(q, r)              { this._emit('place_city',       { q, r }); }
  moveUnit(unitId, toQ, toR)         { this._emit('move_unit',        { unitId, toQ, toR }); }
  attackUnit(attackerId, defenderId) { this._emit('attack_unit',      { attackerId, defenderId }); }
  attackStructure(aId, tq, tr)       { this._emit('attack_structure', { attackerId:aId, tileQ:tq, tileR:tr }); }
  buildStructure(type, q, r)         { this._emit('build_structure',  { type, q, r }); }
  spawnUnit(type, q, r)              { this._emit('spawn_unit',       { type, q, r }); }
  endTurn()                          { this._emit('end_turn',         {}); }

  _emit(event, data) {
    if (!this.socket || !this.connected) { this.onError('Not connected'); return; }
    this.socket.emit(event, { roomCode: this.roomCode, playerId: this.myPlayerId, ...data });
  }
}
