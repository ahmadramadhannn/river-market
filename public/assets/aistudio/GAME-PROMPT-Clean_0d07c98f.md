# River Market: build prompt

Items marked were added to the original idea. Change or delete any of them.

## 1. Vision

A playable semi-3D / 3D shop game. The player runs a mini market on a floating boat moored on a river near their hometown. Customers paddle up in small boats to buy everyday goods. The player sources stock, stores it in a small warehouse, loads the boat and sells.

- Feel: calm, warm, readable. A small business to look after, not a stress test.
- Setting: an Indonesian-style river town. Currency is Rupiah (whole numbers only). UI language is English.
- Platform: desktop browser first (keyboard and mouse), usable on touch screens.
- Art: low-poly, built from code (no external 3D assets needed for the first version).

## 2. Core loop

1. Check the warehouse and see what is running low.
2. Buy stock from a supplier.
3. Stock arrives in the warehouse.
4. Load the boat from the warehouse (limited space).
5. Open a selling session and serve customers through the POS.
6. Read the day's report, deal with spoiled goods, plan tomorrow.

## 3. Calendar and sessions

- Selling days: Monday to Saturday.
- Sunday: the shop is closed. Buying and tidying are still allowed.
- Three sessions a day:

| Session | Game time |
|---|---|
| Morning | 06:00 to 09:00 |
| Noon | 11:00 to 14:00 |
| Evening | 16:00 to 19:00 |

- One real second is one game minute. The clock pauses in menus, but not while serving at the POS.
- The player can rest at the house to skip to the next session.

## 4. Places

| Place | What happens there |
|---|---|
| House | Rest, skip time, read reports |
| Warehouse | Receive, count and store stock; load the boat |
| Boat shop | Sell to customers (POS) |
| Road / motorbike | Travel to suppliers (costs game time) |
| Local market (pasar) | Small quantities, medium price |
| City wholesaler | Packaged goods in cartons, cheapest per unit, longer trip |
| Local farmer | Fresh fruit, vegetables and rice; cheapest fresh goods, longest shelf life |

## 5. Products

- Categories: fruit, vegetables, rice and staples, cooking oil, snacks, drinks, ice cream, household items.
- Each product has: unit, buy price per supplier, sell price, size in cargo slots, shelf life, and whether it needs cold storage.
- Fresh goods spoil. The oldest batch is always sold first (first expired, first out).
- Ice cream needs a freezer in the warehouse and a cooler box on the boat, both with limited space.

## 6. Customers

- Arrive by paddle boat during open sessions and queue at the shop boat.
- Each has a shopping list and limited patience.
- Selling what they asked for earns reputation. Missing items or a long wait lose it.
- Higher reputation brings more customers.

## 7. POS (boat sales)

A real point of sale, not a mock screen.

- Product grid with search and category filter, showing boat stock.
- Cart with quantity editing.
- Payment: cash (with change) and QRIS.
- Receipt with a unique number.
- Sales history, and voiding a sale (stock and money are reversed, the record stays).
- Totals and stock are checked by the server inside one database transaction. The client never sets a price.

## 8. Warehouse inventory management

- Stock on hand per product and per batch, with purchase cost and expiry day.
- Movement ledger: every purchase, load, unload, sale, void, spoil and adjustment.
- Write off damaged or lost stock (the digital count cannot drift, so a full opname is left for later).
- Low-stock warnings.
- Daily report: revenue, cost of goods sold, gross profit, spoilage.

## 9. View and controls

- First person by default. Press `V` to switch to third person.
- `WASD` to move, drag to look, `E` to interact, `Esc` to close panels. On touch: on-screen buttons.

## 10. Auto save

- The player resumes where they left off: boat, house, warehouse or anywhere else.
- Every business action is saved the moment it happens. Position and clock are saved every few seconds and when the tab is hidden or closed.
- The server holds the only true copy of the game state. There is a "new game" reset.

## 11. Tech stack

- Vite, React, TanStack Router and TanStack Query, TypeScript.
- Three.js for the 3D world.
- Backend: Node.js with Hono and SQLite. Shared game rules live in one folder used by both sides.
- Automated tests for money and stock rules.

## 12. Performance

Apply the ideas in MDN's [Optimizing canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas). That page is about 2D canvas, so for a WebGL game use the matching technique:

| MDN idea | In this game |
|---|---|
| Pre-render repeated shapes offscreen | Build textures and signs once on a canvas, then reuse them |
| Batch draw calls | Instanced meshes and merged static geometry |
| Layer canvases; redraw only what changes | 3D canvas plus a DOM HUD that updates only on change |
| Turn off transparency | Opaque WebGL canvas |
| Handle high-DPI, scale cheaply | Cap the device pixel ratio |
| Use `requestAnimationFrame` | One render loop, stopped when the tab is hidden |
| Avoid `shadowBlur` and costly effects | No real-time shadow maps; planar shadows instead (section 15) |

Target: 60 FPS on an ordinary laptop. Show an FPS and draw-call counter with `F3`.

## 13. 3D object structure

Every 3D object is modelled on its own, in its own file, from named parts. When an area loads, the parts that never move are merged; the parts that do stay separate.

| Object | Kept separate (moves or has its own shader) | Merged |
|---|---|---|
| Buildings | doors, windows and shutters, ceiling fans, elevators, destructible walls | outer walls, roof, floors, static trim |
| Furniture and props | drawers, cabinet doors, chair wheels and swivel bases, lamp shades (light shader) | table legs and tabletop, couch frame, static shelves |

The same rule covers everything else:

| Object | Kept separate | Merged |
|---|---|---|
| Shop boat | awning shutter, counter doors, cash drawer, lanterns | hull, deck, posts, roof, counter |
| Vehicles | wheels | frame, seat |
| People | hand-held items such as the paddle | each character is one skinned mesh on a skeleton (section 16) |
| Plants and crates | each copy (instanced) | nothing |

- A separate part still has to be cheap: moving parts that share a material are drawn together in one batch, and each one keeps its own transform.
- Each moving part states its hinge (pivot), how it moves and what triggers it.
- Elevators and destructible walls follow the same rule when the game has them. The first one is a goods lift at the wholesaler. Nothing can be destroyed yet.

## 14. Collision detection

Nothing solid can be walked or paddled through.

Details:

- The player cannot pass through walls, furniture, counters, vehicles or people, and cannot fall into the river.
- Closed doors block the way and open doors let the player through.
- Moving into something at an angle slides along it instead of stopping dead. Running never tunnels through thin objects.
- Customer boats never overlap each other, the shop boat or the dock.
- The third-person camera moves closer instead of clipping through walls and roofs.
- Use simple shapes (boxes and circles), not the visible triangles. Each 3D object declares its own collider next to its parts.
- Check only nearby colliders (a spatial grid), so cost does not grow with the size of the town.
- Interaction zones (the `E` prompts) stay separate from solid colliders.
- `F4` draws all colliders for debugging. Automated tests cover blocking, sliding and doors.

## 15. Planar techniques

Use flat-plane rendering tricks for the two effects the scene needs most: reflections and shadows.

Details:

- **Planar reflection:** the river mirrors the shop boat, customer boats, houses, trees and sky, with a gentle ripple distortion.
- **Planar shadows:** characters, boats and vehicles cast a flattened shadow onto the ground, deck or dock. The shadow follows the pose and the time of day, and never spills past the surface it sits on.
- A reflection draws the scene a second time, so render it at reduced resolution, leave out small objects, and skip it when no water is in view.
- Add a graphics setting (high or low) that turns reflections off on slow devices.

## 16. Character rigging

The player, customers and sellers are rigged characters that bend at their joints, not stiff blocks.

Details:

- Build a skeleton and skinned mesh in code: hips, spine, chest, neck, head, and on each side shoulder, elbow, hand, hip, knee and foot.
- All characters share one skeleton layout and one set of animations. Clothes, hats and colours vary.
- Animations: idle, walk, run, paddle, hand over money or goods, wave, and a happy or unhappy reaction after a sale.
- Blend smoothly between animations. Walking speed matches the steps, so feet do not slide.
- Paddles, hats and goods attach to the hand and head bones.
- Each character costs one draw call. Characters out of view stop animating.

## 17. Working rules

- Initialize a git repository.
- Commit after every change or update, with a message that says what changed.
- Keep a README with setup and run steps.

## 18. Done when

### First playable

- A new player can buy stock, store it, load the boat and complete a sale.
- Money and stock stay correct after a reload.
- Perishables spoil and are reported.
- First and third person both work.
- Tests and production build pass.
- Moving parts are separate from merged static geometry in every area.

### Next milestone: physical presence

- [ ] The player cannot walk through any solid object or into the river, and closed doors block.
- [ ] The third-person camera never clips through a wall or roof.
- [ ] The river shows reflections, and characters and boats cast planar shadows.
- [ ] Every person is a rigged character with idle, walk and paddle animations at least.
- [ ] Still 60 FPS on an ordinary laptop, checked with `F3`.

## 19. Later

Boat and warehouse upgrades, credit for regulars (*bon*), price setting, weather and river level, rowing the shop to other docks, delivery orders, hiring a helper, sound and music, 3D model assets, accounts and cloud saves.
