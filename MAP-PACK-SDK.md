# AHIHI CS — MAP PACK SDK (v2.0)

## 1. Nguyên tắc thiết kế (Tactical-First)
- **Thiết kế chiến thuật trước, cảnh quan sau:** mọi bản đồ phải có `blueprint.json` xác định mặt bằng (`footprint`), hướng giao tranh, `>= 3` tuyến đường (Main / Mid / Flank / Vertical), vị trí Bomb Site A/B và không cho phép bắn tỉa trực diện giữa hai điểm hồi sinh (`LOS = 0`).
- Mỗi bản đồ là một **Map Pack độc lập** nằm trong `client/assets/maps/packs/<map-id>/` (cùng bản JSON đồng bộ hai chiều tại `client/assets/maps/<id>.json` và `server/src/maps/<id>.json`).
- Game Core (`world.js`, nhân vật, vũ khí, hitbox, raycast, damage, multiplayer) **không phải viết lại logic** khi thêm map mới.
- Mọi đường dẫn tài nguyên trong `map.json` đều tương đối so với thư mục map; chặn đường dẫn `..` hoặc tuyệt đối.

## 2. Cấu trúc một Map Pack chuẩn (v2.0)
```text
client/assets/maps/packs/
└── factory/
    ├── map.json          # Manifest SDK + tactical summary
    ├── blueprint.json    # Bản vẽ chiến thuật (footprint, routes, bombSites, ambushSpots, sightlines)
    ├── scene.glb         # Hình học môi trường & đạo cụ glTF 2.0 nhị phân
    ├── collision.glb     # Hình học va chạm glTF 2.0 đồng bộ hộp AABB
    ├── spawns.json       # Điểm xuất phát bất đối xứng teamA / teamB
    └── lighting.json     # Ánh sáng, bầu trời, sương mù
```

## 3. Lược đồ `blueprint.json`
- `footprint`: `{ shape, width, depth, areaRatio, polygon, carvedZones }` — định hình mặt bằng không vuông (chữ L, giật cấp, cắt kênh nước, hào băng).
- `bombSites`: `[{ id: "A"|"B", name, x, y, z, radius }]`.
- `routes`: tối thiểu 3 tuyến (`laneType`: `main | mid | flank | vertical`, `minWidthM`, `maxElevationM`, `waypoints`).
- `elevationZones`: khu vực tầng 2 / cầu thang / boong tàu (`h_step <= 0.42m` tương thích NavGrid 2.5D).
- `sightlines`: xác nhận chặn tầm nhìn spawn-to-spawn và kiểm soát góc bắn chủ đạo.

## 4. Thước đo chất lượng 100 điểm (`tools/evaluate_maps.mjs`)
- **Khác biệt bố cục chiến thuật (25đ):** mặt bằng phi vuông, spawn bất đối xứng, có `blueprint.json` + Bomb Site.
- **Kiến trúc & Địa hình (20đ):** đa tầng leo được bằng NavGrid 2.5D, cầu thang hợp lệ, công trình đi vào được.
- **Bản sắc hình ảnh & Đạo cụ (20đ):** đa dạng vật liệu, trang trí, cột mốc kiến trúc, `.glb` hợp lệ.
- **Đa dạng hướng đánh ≥ 3 làn (15đ):** tối thiểu 3 tuyến thực sự đi qua được trên NavGrid.
- **Cân bằng hai phe (10đ):** 0 tia nhìn thẳng spawn-to-spawn và cân bằng cự ly tiếp cận Site A/B.
- **Hiệu năng (10đ):** giữ số hộp/trang trí gọn nhẹ cho FPS cao.
- Bản đồ tiêu biểu (`factory`, `nhatrang`, `hoian`, `iceland`) bắt buộc đạt **>= 85/100** và vượt qua mô phỏng Bot A vs Bot B trực tiếp.

## 5. Quy trình tạo / kiểm tra map
1. Chạy `python3 tools/map_overhaul.py` để sinh bản đồ JSON đồng bộ và Map Pack SDK (`.glb`, `blueprint.json`, `spawns.json`, `lighting.json`).
2. Chạy `node client/tools/build-catalog.js` để cập nhật `client/assets/maps/catalog.json`.
3. Chạy `node tools/evaluate_maps.mjs` để chấm điểm và mô phỏng Bot A vs Bot B.
