## Mansion & exit confirmation patch
- Added YES/NO confirmation for ESC, lobby leave, and Electron window close.
- Raised the Mansion upper roof/ceiling by ~2m, widened the two side staircases, and added a rear exterior staircase to the second-floor corridor.
- Removed window glass panels and opened the central rear upper-floor entry.
- Added server-authoritative destructible wooden doors with bullet marks, splinter effects, collision removal, and multiplayer state sync.
- Added regression tests for destructible Mansion doors and automatic knife switching on fully depleted ammo.


## Character Upgrade – Realistic Balanced (2026-11-29)
- Kích hoạt model GLB rigged có sẵn trong Core Pack cho cả hai phe; giữ fallback procedural nếu asset không tải được.
- Gắn áo giáp, túi đạn, radio, dây đeo, mũ, kính, khăn che mặt và đệm gối trực tiếp lên xương; geometry/material dùng chung theo phe.
- Ánh màu phe giảm xuống để giữ shading/vật liệu gốc, nhận diện đội tập trung ở gear.
- Dùng clip locomotion của Universal Animation Library cho idle/walk/run/crouch/jump; thêm phản ứng bắn, trúng ngực/đầu và chết.
- Không thay đổi server hitbox, snapshot, physics, điều khiển hoặc giao thức multiplayer.
- Thêm test kiểm tra GLB, skeleton, bindings hai phe và tên clip.

# CHANGELOG — AHIHI CS (Map Pack Architecture)

## [GPU an toàn mặc định (áp lại)]
- Electron: mặc định KHÔNG còn ép card rời / D3D11 / zero-copy / gpu-rasterization / ignore-gpu-blocklist (gây `GPU process exited exit_code=34` trên laptop AMD 2 card). Bật lại bằng `HACHIHI_FAST=1`. Chọn card rời bằng Cài đặt Windows → Đồ họa → electron.exe → Hiệu suất cao.
- Nhật ký `hachihi-client.log` ghi card đồ họa Chromium đang dùng; các .bat in 60 dòng cuối nhật ký.

## [Nhân vật: hạ súng khi chạy, trúng đạn, ngã chết, đổi súng]
- **Hạ súng khi chạy** (`readyTarget`/`armsPose` trong `gait.js`): chạy hết tốc độ (>3.8 m/s) thì cả nhóm tay + súng xoay quanh vai, nòng chúc xuống ~45° và hơi chéo người; đi bộ/ngồi/đứng vẫn giữ súng ngắm. Vừa bắn thì nâng súng lên ngay (giữ 0.9 s).
- **Trúng đạn:** server broadcast tin mới `flinch` ({v, k, head}) cho mọi người khi đạn trúng mà nạn nhân chưa chết (`combat.js`, `applyDamage`). Client (`main.js` -> `world.noteHit`) làm nạn nhân giật thân về phía bị đẩy (theo vị trí kẻ bắn so với hướng nhìn của nạn nhân), đầu hất mạnh hơn khi bị bắn đầu, tay giật lên. Client cũ bỏ qua tin này.
- **Ngã chết theo khớp** (`deathPose` + `makeCorpse`/`updateCorpse`): gối khuỵu, thân đổ như vật rơi (gia tốc), tay buông súng, đùi dạng ra, nảy nhẹ lúc chạm đất. Ngã ngửa nếu bị bắn từ phía trước, ngã sấp nếu từ phía sau, nghiêng sang bên theo hướng đạn; bị bắn đầu thì đổ nhanh hơn và đầu hất ra sau. Hướng ngã lấy từ tin `kill` (`world.noteKill`). Nhân vật GLB vẫn đổ cả khối như cũ.
- **Đổi súng:** hạ súng xuống 0.24 s, đổi hình ở giữa động tác rồi nâng lên (`setSlot`/`swapAmount`). Nhân vật chưa hiện (vừa vào phòng/hồi sinh) thì đổi ngay.
- Test mới trong `test/gait.mjs` (hạ súng, giật, đổi súng, ngã chết: hướng, đơn điệu, không NaN, nảy dưới 3 cm). `applyDamage` kiểm tra bằng phòng giả: trúng thường phát `flinch`, trúng chết chỉ phát `kill`. Test server (`npm test` trong `server`) chưa chạy được ở môi trường này vì thiếu `node_modules`.
- Chưa xem bằng mắt trong game.

## [Nhân vật: chuyển động tự nhiên hơn]
- **Sửa lỗi đầu gối:** `knee.rotation.x` trước đây DƯƠNG, tức gối gập về phía trước (ngược giải phẫu, nhìn như chân chim). Nay ÂM và chỉ gập trong pha vung chân về trước, gần thẳng khi chạm đất.
- Mới `gfx/gait.js` (thuần toán, có test `test/gait.mjs`): chiều dài bước theo tốc độ để bàn chân không trượt; hướng di chuyển so với hướng nhìn; tư thế ngồi.
- Chân xoay về hướng chạy (tối đa ~63°), đi lùi thì bước ngược; thân trên vẫn quay mặt về phía ngắm, thân xoắn nhẹ theo chân, nghiêng sang bên khi đi ngang. Trước đây chân luôn bước dọc theo hướng nhìn nên đi ngang trông như trượt.
- Ngồi thật: hông hạ, đùi nâng, gối gập, thân cúi (bàn chân vẫn chạm đất, mắt hạ 0,45 m khớp hitbox). Trước đây chỉ ép dẹt cả người bằng `scale.y`.
- Thở khi đứng yên, giật súng khi người đó bắn (`Character.kick()`, gọi từ tin `shot` trong `main.js`), đung đưa tay khi chạy, chuyển trạng thái mượt (quán tính) thay vì đổi đột ngột.
- Quần áo, áo giáp, túi dùng texture vải dệt + pháp tuyến sinh bằng code (`proctex.fabric`), UV phẳng theo mét.
- `world.js`: truyền vận tốc đã làm mượt, góc quay và mức ngồi vào `animate`; bỏ ép dẹt.
- `bindings.json`: gỡ liên kết nhân vật mannequin Quaternius (hình người trơn, cầm súng trước ngực, trông cứng); nhân vật dựng bằng code được dùng lại. File GLB vẫn còn trong `assets/core/characters/` nếu muốn dùng lại.
- Chưa xem bằng mắt trong game.

## [Tinh chỉnh texture procedural]
- Vải: 32 ô mỗi 256 px (tay áo 26, găng 30), pháp tuyến yếu hơn (1,7) để tránh moiré khi nhìn sát.
- Texture súng 512×512 mặc định (đổi bằng `localStorage hachihi.guntex` = 256 | 512 | 1024); vải giữ 256. Số vết xước, độ dài vết và độ mạnh pháp tuyến tự bù theo độ phân giải nên hình dạng không đổi. Sinh 5 bộ ở 512 mất khoảng 0,4 giây lúc khởi động.
- Không có god rays trong bản này (chưa từng được thêm).

## [Đồ họa procedural: vật liệu súng + tay]
- Mới `client/src/gfx/proctex.js`: texture PBR sinh bằng code (thuần số, chạy được trong Node): thép chải có vết xước và mảng mòn lộ kim loại, thép sơn đen parkerized, nhựa polymer sần hạt, gỗ có vân, vải dệt. Mỗi bộ có màu + bản đồ pháp tuyến + độ nhám/kim loại sinh từ cùng một lớp nhiễu; lặp liền mạch; 256×256, sinh 5 bộ khoảng 0,1 giây.
- `guns.js`: `GUN_MAT` (steel, dark, poly, wood, glove, sleeve) dùng các texture trên (lỗi => tự dùng vật liệu phẳng cũ). `shapes.js`: `buildGroup` tạo UV phẳng theo mét (`planarUV`) nên texture lặp đều trên mọi chi tiết súng.
- Tay: bàn tay có gờ khớp, ngón 3 đốt có khớp tròn, ngón cái 2 đốt, cổ tay + đai găng; tay áo có nếp gấp và gấu tay (`sleeveArm`). Lỗi dựng tay không làm hỏng viewmodel.
- Test mới `client/test/proctex.mjs`. Chưa xem trong game thật (sandbox không có `three`).

## [Sửa: cầm dao vẫn như đang bắn súng]
- Nguyên nhân: server vẫn gửi tin `shot` cho nhát dao nên client vẽ vệt đạn vàng + loé nòng; ViewModel bật loé nòng và camera giật theo bảng súng trường (dao không có mục giật).
- `main.js`: tin `shot` của dao không vẽ vệt đạn/loé nòng (chỉ còn tiếng vung dao của người khác); dao không giật camera, chỉ vung tay (`vm.kick(2.2)`).
- `viewmodel.js`: dao không có loé nòng.
- `weapons.js` (`weaponForKey`): phím 1 = súng chính, phím 2 = súng phụ; thiếu loại nào thì lấy loại còn lại, nên từ dao luôn quay lại súng bằng phím 1 hoặc 2. Test mới `client/test/weaponkeys.mjs`.

## [Gỡ súng Kenney]
- Xoá `client/assets/core/weapons/` (9 file GLB + giấy phép Kenney), bỏ `weapons` và `weaponFit` khỏi `bindings.json`, bỏ mục `core/weapons/` khỏi `licenses.json`, sinh lại `manifest.json` bằng `node tools/pack-assets.js` (còn 1 asset: nhân vật Quaternius).
- Súng quay về model dựng bằng code trong `guns.js` (code đã sẵn đường lùi: `visuals.weaponFit/weaponModel` trả `null` khi không có binding). Muốn dùng model súng khác: thêm GLB vào `assets/core/weapons/<id>/`, ghi `bindings.weapons` + `bindings.weaponFit`, chạy lại `pack-assets.js`.
- Chưa xem bằng mắt trong game.

## [Súng GLB — Kenney Blaster Kit]
- 9 súng (`rifle, ak, smg, sniper, lmg, pistol, deagle, shotgun, autoshotgun`) dùng model Kenney Blaster Kit (CC0) trong `assets/core/weapons/`. File đã chỉnh sẵn: đổi tỉ lệ, dời gốc toạ độ về chỗ tay cầm, nhúng texture `colormap.png` vào GLB (bản gốc tham chiếu file ngoài). Dao vẫn dựng bằng code.
- `bindings.weaponFit`: số đo từng khẩu (chỗ tay phải/trái, độ cao nòng, độ cao thước ngắm). `buildHands` (guns.js) đặt găng theo số đo này; `ViewModel` dùng `adsY` của nó; `visuals.weaponModel` dùng `muzzleY`.
- **Sửa lỗi:** `ViewModel` được tạo trước khi thư viện GLB nạp xong nên súng GLB không bao giờ hiện ở góc nhìn thứ nhất. Thêm `ViewModel.rebuildGuns()` và `clearGunCache()`, gọi trong `main.js` sau khi nạp xong.
- Chưa xem bằng mắt trong game.

## [Nhân vật GLB đầu tiên — Quaternius UAL]
- Thêm `assets/core/characters/mannequin/ual1_standard.glb` (CC0, Quaternius Universal Animation Library, bản không root motion), gắn cho cả hai phe trong `bindings.json`; giấy phép trong `licenses.json`; `manifest.json` sinh lại bằng `tools/pack-assets.js`.
- `glbCharacter.js`: quay model về hướng -Z (`MODEL_FACES_PLUS_Z`), tô màu theo đội (`TEAM_TINT`), nghiêng thân theo góc ngắm bằng quaternion theo trục thật của xương, gắn súng vào ngực (`GUN_REST`) khi model không có node `WeaponSocket`; hỗ trợ `bindings.animations` (clip nằm ở file riêng).
- `animLogic.js`: thêm tên clip của UAL (`Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Crouch_Fwd_Loop`, `Jump_Loop`) và tránh chọn nhầm `Walk_Formal_Loop`, `Jump_Land`. Thêm test trong `test/assets.mjs`.
- `visuals.js`, `assetManifest.cjs`, `assetstore.js`: nạp trước, kiểm tra và gộp `bindings.animations`.
- Chưa xem bằng mắt trong game (môi trường làm việc không có GPU/three).

## [Đồ họa — bóng đổ]
- `world.js` (`applyGfx`): `shadow.normalBias` tính theo kích thước texel của bản đồ bóng thay vì cố định 0.05 (mức Cao 2048 giữ nguyên ~0.05; mức thấp bớt nhiễu bóng, mức Rất cao bớt hở chân bóng). Chưa kiểm tra bằng mắt trên GPU thật.

## [Chẩn đoán màn hình trắng]
- `world.js`: bắt sự kiện `webglcontextlost/restored` (mất WebGL làm mọi lệnh vẽ bị bỏ qua: Draw 0 + màn hình trắng); khi khôi phục tự dựng lại bản đồ.
- `main.js`: bảng báo lỗi tự hiện nguyên nhân khi mất WebGL hoặc khi 3 giây liền không có lệnh vẽ (kèm bản đồ, trạng thái Environment FX, vị trí camera); chế độ an toàn `?safe=1` hoặc `localStorage hachihi.safe=1` tắt Environment FX.
- `weather.js`: cầu chì, nếu Environment FX lỗi thì tự tắt, trả ánh sáng/sương về gốc và báo lỗi, game vẫn chạy.

## [1.0.0 - Map Pack Refactor] - 2026-11-26
- Tách kiến trúc bản đồ thành các module độc lập tại `client/src/maps/`:
  - `MapRegistry.js`: Tự động quét, chống trùng ID, lọc theo môi trường/tên và hỗ trợ `refreshMaps()`.
  - `MapValidator.js`: Xác thực `map.json` (semver, ID, đường dẫn an toàn) và `spawns.json`.
  - `MapLoader.js`: Tải `spawns.json`, `lighting.json`, `scene.glb`, `collision.glb` và giải phóng geometry/material/texture khi chuyển map.
  - `MapManager.js`: Điều phối vòng đời map (`loadMap`, `unloadCurrentMap`, `getCurrentMap`, `getSpawnPoint`, `setQuality`).
  - `MapEnvironment.js`, `MapCollision.js`, `MapSpawnManager.js`.
- Bổ sung các Map Pack mẫu `map-desert`, `map-warehouse`, `map-forest` và khuôn mẫu `map-template`.
- Thêm `client/tools/build-catalog.js` sinh `catalog.json` cho môi trường web/build.
- Bổ sung tài liệu `MAP-PACK-SDK.md`.

## 2026-11-29 – Mansion layout & room lighting update
- Reworked Mansion team starts: Team A starts inside the main mansion / behind it; Team B starts behind the opposite cross-wall.
- Added a narrow single-player passage on the left side of the cross-wall and a small cottage beyond it.
- Added three room light switches (main hall, rear room, cottage). Press **T** near a switch to toggle that room's light.
- Room-light state is validated by the server and broadcast to all players in the room; reconnecting clients receive the current state.
- Dark rooms reduce ambient/sun/bounce lighting locally; muzzle flash remains an active short-range light source.

## Mansion update (2026-11-29)
- Rebuilt the mansion mezzanine floor with two openings and added symmetric interior staircases with handrails and balusters.
- Reworked the rear elevation into framed window openings on both levels, with dark inset panes and stone/wood trim.
- Moved Team A spawn points away from the stair collision volumes while keeping one spawn behind the house.
- Kept client/server mansion JSON identical.

## 2026-11-29 – Mansion room access + ambient crash fix
- Fixed `World.setAmbient/applyAmbient` to accept only arrays of effect names; numeric `theme.ambient` values no longer cause `kinds.filter is not a function` during weather/Auto Quality refresh.
- Reworked Mansion side and rear upper-floor wall segments to create actual window openings with trim.
- Added real doorway gaps between the central hall and side wings, and between side wings and rear rooms.
- Moved the two stair runs outward and aligned rear doorway openings so the stair collision does not seal the room exits.
- Added Mansion navigation checks for both side wings and rear exits; client and server map JSON remain byte-identical.
\n\n## Mansion — source-map inspired update (2026-11-29)\n- Tách hành lang tầng hai và bốn phòng ngủ; bổ sung chiếu nghỉ, nội thất, lan can và mạng nhện.\n- Thêm cửa gỗ bản lề tương tác bằng E, đồng bộ trạng thái qua server và collider bật/tắt theo trạng thái cửa.\n- Team A (Terrorists) spawn trong nhà; Team B (Counter-Terrorists) spawn ngoài tường.\n- Tham chiếu entity/spawn từ `css-1198-cs_st_mansion.bsp`; xem `docs/MANSION-SOURCE-REFERENCE.md`.\n
## 2026-11-29 — Mansion visual reconstruction pass
- Reworked the Mansion upper floor into a walkable two-wing gallery with a central open atrium; added collision rails and verified stair/landing support heights.
- Rebuilt both stair flights to reach the upper level and added the top landings.
- Added a pitched dark roof, eaves, chimney, front porch, courtyard paving, hedge returns, and a pitched roof for the side outbuilding.
- Added a dedicated corrugated slate roof material.
- Kept the Mansion JSON synchronized between client and server.
- Hardened legacy `GameMap.allBoxes()` handling when test fixtures omit `doorBoxes`.
