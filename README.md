# Realm & Resource

Hex-based 1v1 strategy game — Chess tactics meets Catan resource management.

## Setup

```bash
npm install
npm run dev      # or: npm start
```

Open two browser windows to `http://localhost:3000`

- Window 1: click **Host New Game** → share the room code
- Window 2: paste the code → click **Join Game**

## File Structure

```
/client
  index.html          ← game shell + all CSS
  js/
    main.js           ← entry point, input handling, game loop
    map.js            ← hex math, grid generation, fog of war
    units.js          ← unit definitions, movement BFS, combat math
    render.js         ← all canvas drawing (perspective rotation per player)
    ui.js             ← HUD, menus, tooltips, floaters, turn flash
    network.js        ← socket.io client wrapper

/server
  server.js           ← express + socket.io, room management
  gameState.js        ← authoritative game logic (source of truth)
  mapGen.js           ← server-side hex math + map generation

package.json
```

## Key Design Decisions

- **Server is authoritative** — clients send actions, server validates + broadcasts state
- **Shared fog** — revealing a tile reveals it for both players
- **Perspective rotation** — P1 sees their edge at bottom (normal), P2's canvas is rotated 180°
- **Road networks** — roads owned by a player cost 0.01 move to traverse (effectively free connected network)
- **3 actions per turn** — move, build, attack, or spawn each cost 1 action

## Next Steps

- [ ] Win condition polish (city HP / sieging)
- [ ] Sound effects
- [ ] Mobile touch support
- [ ] Persistent stats + Google auth
- [ ] Deployment (Railway / Render)
