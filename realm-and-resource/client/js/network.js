// ─────────────────────────────────────────────
// network.js  —  socket.io client, room + action sync
// ─────────────────────────────────────────────

export class NetworkManager {
  constructor(onStateUpdate, onEvent, onError) {
    this.socket = null;
    this.roomCode = null;
    this.myPlayerId = null;
    this.onStateUpdate = onStateUpdate; // (state) => void
    this.onEvent = onEvent;             // (event) => void  e.g. floaters, sounds
    this.onError = onError;             // (msg) => void
    this.connected = false;
  }

  connect(serverUrl) {
    // Dynamically load socket.io from the server
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = serverUrl + '/socket.io/socket.io.js';
      script.onload = () => {
        this.socket = io(serverUrl);
        this._attachListeners();
        this.socket.on('connect', () => {
          this.connected = true;
          resolve();
        });
        this.socket.on('connect_error', reject);
      };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  _attachListeners() {
    const s = this.socket;

    // Server sends full state on any change
    s.on('state', ({ state }) => {
      this.onStateUpdate(state);
    });

    // Server sends incremental events (floaters, sounds, etc.)
    s.on('event', (event) => {
      this.onEvent(event);
    });

    // Server error messages
    s.on('error_msg', ({ msg }) => {
      this.onError(msg);
    });

    // Room joined confirmation
    s.on('room_joined', ({ roomCode, playerId }) => {
      this.roomCode = roomCode;
      this.myPlayerId = playerId;
    });

    s.on('disconnect', () => {
      this.connected = false;
      this.onError('Disconnected from server');
    });
  }

  // ── Lobby ──────────────────────────────────
  hostRoom() {
    this.socket.emit('host_room');
  }

  joinRoom(code) {
    this.socket.emit('join_room', { code: code.toUpperCase() });
  }

  // ── Game actions ───────────────────────────
  // All actions are emitted to server; server validates + broadcasts new state

  placeCityCenter(q, r) {
    this._emit('place_city', { q, r });
  }

  moveUnit(unitId, toQ, toR) {
    this._emit('move_unit', { unitId, toQ, toR });
  }

  attackUnit(attackerId, defenderId) {
    this._emit('attack_unit', { attackerId, defenderId });
  }

  attackStructure(attackerId, tileQ, tileR) {
    this._emit('attack_structure', { attackerId, tileQ, tileR });
  }

  buildStructure(type, q, r) {
    this._emit('build_structure', { type, q, r });
  }

  spawnUnit(type, q, r) {
    this._emit('spawn_unit', { type, q, r });
  }

  endTurn() {
    this._emit('end_turn', {});
  }

  _emit(event, data) {
    if (!this.socket || !this.connected) {
      this.onError('Not connected to server');
      return;
    }
    this.socket.emit(event, { roomCode: this.roomCode, playerId: this.myPlayerId, ...data });
  }
}
