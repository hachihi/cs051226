# Nâng cấp nhân vật Realistic – Balanced

## Thay đổi trong bản này
- Bật binding model `core/characters/mannequin/ual1_standard` cho cả hai phe A/B. Model nằm trong Core Pack, giấy phép CC0 đã khai báo trong manifest.
- Model GLB có skeleton và 43 clip hoạt ảnh; game ưu tiên GLB khi tải thành công, nếu không tải được thì tự quay về nhân vật procedural cũ.
- Gắn áo giáp, plate carrier, túi đạn, radio, dây nhận diện đội, mũ, kính, khăn che mặt và đệm gối lên các bone tương ứng. Geometry và material được cache theo phe, không nhân bản texture cho từng người chơi.
- Dùng clip có sẵn cho idle/walk/jog/crouch/crouch-walk/jump/death; phản ứng bắn và trúng ngực/đầu phát clip one-shot.
- Không thay đổi hitbox, vị trí spawn, vật lý, snapshot, điều khiển hoặc giao thức multiplayer.

## Auto Quality / Balanced
- Không thêm texture độ phân giải cao hay tải asset từ CDN.
- Tận dụng model đã nằm trong Core Pack; phụ kiện dùng hình học nhỏ và vật liệu chia sẻ.
- Renderer và Auto Quality hiện hữu vẫn quyết định shadow, render scale, anisotropy và hiệu ứng môi trường.
- Nếu thư viện GLB lỗi/thiếu, game dùng fallback procedural để giữ khả năng chơi.

## Kiểm thử
- `npm test`: toàn bộ test suite đạt, gồm test mới `test/characterRig.mjs`.
- `node --check` các file JS đã sửa: đạt.
- Manifest: hợp lệ; hai binding A/B trỏ tới asset tồn tại.
- Build Electron chưa chạy được trong môi trường đóng gói vì thiếu dependency `esbuild`; cần chạy `npm ci` rồi `npm run build` trên máy phát triển trước khi phát hành installer.
