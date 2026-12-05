# AHIHI CS – Weapon graphics pass

## Scope
- Visual-only pass for procedural first-person weapon models in `client/src/gfx/guns.js`.
- Adds low-poly metallic fastener heads, a compact selector detail, and subtle grip ribs.
- Details are merged by material into a small number of meshes to limit draw calls.
- Existing GLB weapon assets are left untouched so their authored geometry and `weaponFit` data remain authoritative.

## Compatibility safeguards
- Does not change weapon IDs, server weapon stats, hit detection, muzzle/eject coordinates, reload/recoil logic, or multiplayer messages.
- Keeps the `buildGun(id) -> { group, muzzle, eject, len }` API unchanged.
- No new dependencies and no changes to Three.js or Electron versions.
- Auto Quality behavior is untouched.

## Validation performed
- JavaScript syntax check across client source/electron/shared: passed.
- JSON parse check across client JSON files: passed.
- `client/test/weaponkeys.mjs`: passed.
- Full client `npm test` and production bundle were not run because dependencies were not installed; `npm ci` timed out in this environment.
