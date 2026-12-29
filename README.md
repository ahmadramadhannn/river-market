# River Market

A calm 3D Indonesian floating river market mini-mart game built with Three.js, React, TanStack Query & Router, Hono, and SQLite (`node:sqlite`).

## Features

- **3D River Town**: Floating shop boat (*Warung Apung*), wooden pier, Indonesian stilt house, warehouse with chest freezer, riverside road & motorbike, wholesaler building with animated goods lift, instanced coconut palms/reeds/crates.
- **Performance & Graphics**: Merged static geometry per material, procedural offscreen `CanvasTexture` palette, opaque WebGL canvas, planar river reflections (High/Low toggle), planar projected shadows clamped to ground/deck bounds, rigged single-draw-call `SkinnedMesh` characters with smooth animation blending, `F3` FPS/draw calls, `F4` collision boxes.
- **Business Loop**: Travel to Local Market (*Pasar*), Local Farmer, or City Wholesaler to buy stock (cartons & fresh shelf-life bonuses). Store stock in warehouse/freezer, load onto boat/cooler, serve paddle-boat customers through the POS (Cash with change, QRIS, receipts, sales history & void).
- **Authoritative SQLite Backend**: Hono REST API validates prices, stock, FEFO batch allocation, cargo/cooler limits, spoilage, daily reports, and auto-saved player pose/clock inside SQLite transactions.

## Requirements

- Node.js 22+ (uses built-in `node:sqlite`)

## Setup & Run

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

## Tests & Production Build

```bash
npm test       # Shared rules, collisions, and SQLite transaction tests
npm run lint   # TypeScript type check
npm run build  # Build client and server bundles
npm start      # Run production server on port 3000
```

## Controls

- `WASD` / Arrow keys to move (hold `Shift` to run)
- Drag mouse on canvas to look around
- `E` to interact with doors, boat POS, warehouse, motorbike, house, or goods lift
- `V` to switch between first-person and third-person view
- `Esc` to close panels or open menu
- `F3` FPS & draw-call counter
- `F4` Show collision boxes
