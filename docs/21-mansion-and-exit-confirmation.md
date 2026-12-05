# Mansion & exit confirmation patch

## Exit flow
- `ESC` in a game or lobby opens the in-game confirmation dialog.
- `YES` sends the room leave message and returns to the main menu.
- `NO` closes the dialog and keeps the player in the current room.
- The lobby `Rời phòng` button uses the same confirmation dialog.
- Electron window close opens a native YES/NO confirmation dialog. `NO` cancels the close.

## Mansion geometry
- Increased Mansion map boundary to 132m and moved the four boundary walls to match.
- Raised the second-storey roof/eaves/chimney assembly by approximately 2m and added collision wall extensions around the upper perimeter.
- Widened both existing side stair flights from 4.25m to 5m without changing their original rise/run.
- Added a long rear exterior staircase (20 steps) and a landing that reaches the central rear upper-floor opening.
- Opened the lower central rear wall section and removed its lower sill so the rear stair can enter the second-floor corridor.
- Removed translucent window panels; window frames remain, with no glass collision.

## Destructible wooden doors
- All four Mansion bedroom doors are marked breakable with 150 HP.
- Server raycasts closed doors before applying player damage. A closed door blocks the current bullet even for weapons with wall penetration.
- Each hit updates door HP and broadcasts `mapdoorhit`; clients show progressive darkening and small bullet marks.
- At 0 HP, the server marks the door broken, removes its collision, and broadcasts `mapdoor` with `broken: 1`.
- Clients hide the door leaf, play a short low-cost wood-fragment effect, and remove local collision.
- Door open/close by `E` remains available until the door is destroyed.
- Room state includes open, broken, and HP data so late joiners receive the current door state.

## Regression tests
- `server/test/mansion-doors.js`: closed/open/broken collision and ray detection.
- `server/test/auto-knife.js`: verifies the server automatically selects the knife when the current weapon has no magazine or reserve ammo.
- Mansion JSON is kept byte-for-byte equivalent in meaning between client and server map folders.
