# AHIHI CS — phiên bản 0.11.0-alpha

Game FPS 3D chiến thuật 5 đấu 5 lấy cảm hứng từ CS, xây dựng bằng **Three.js + WebSocket + Node.js**, hỗ trợ chơi **Một mình (Offline với Bot)**, **Mạng nội bộ (LAN)** và **Online**, đóng gói ứng dụng Windows (Electron) hoặc chạy trực tiếp trên trình duyệt.

> **Điểm nổi bật ở 0.11 (Nền tảng & Chất lượng):**
> - **Kiến trúc client tách module:** `config/features.js` (Feature Flags), `app/EventBus.js`, `app/GameState.js`, `core/PerformanceMonitor.js` tách gọn khỏi `main.js`.
> - **Đồ họa PBR & Ánh sáng:** chuẩn hoá `roughnessMap` procedural cho toàn bộ bề mặt (bê tông, kim loại gợn sóng, thùng gỗ, thùng phuy, mặt đường/vũng nước, 8 chất liệu bản đồ địa danh) và nâng cấp ánh sáng/không khí bản đồ `warehouse`.
> - **Điều hướng Bot đa tầng 2.5D:** hỗ trợ cầu thang, hành lang tầng 2, tự mở cửa và giữ độ tương thích ngược cho `server` và `offlineHost`.
> - **Radar 2D & HUD trực quan:** bản đồ nhỏ real-time hiện đồng đội, điểm đặt bom A/B, kẻ địch bị phát hiện/nổ súng và hiệu ứng flash Round Box khi đặt/gỡ bom hoặc hết vòng.
> - **Chơi Một mình (Offline) & LAN cổng 3000:** chế độ Offline cục bộ cho toàn bộ 28 bản đồ cùng chế độ chọn nhanh Solo / 1v1 / 5v5; mặc định cổng thống nhất `3000`.
> - **Mansion & Cửa/Cửa sổ mở:** toàn bộ cửa sổ Mansion bỏ kính chắn để bắn và nhảy qua được, cửa gỗ quay khớp collider, thông cầu thang trong/ngoài lên hành lang tầng 2.

---

## Cấu trúc dự án

```text
ahihi-cs/
├── client/
│   ├── src/
│   │   ├── main.js                   Bootstrap kết nối các module chính
│   │   ├── config.js                 Cấu hình server mặc định, bước vật lý 120Hz
│   │   ├── config/features.js        Feature Flags cho lộ trình nâng cấp
│   │   ├── app/
│   │   │   ├── EventBus.js           Bus sự kiện tách UI / vòng lặp / mạng
│   │   │   └── GameState.js          Trạng thái trận & reset đồng bộ
│   │   ├── core/
│   │   │   └── PerformanceMonitor.js Thống kê F3 và Benchmark F4 (0.11)
│   │   ├── offline/offlineHost.js    Máy chủ cục bộ trong trình duyệt cho Offline Solo
│   │   ├── game/                     World 3D, Controller bước cố định, vật lý ném
│   │   ├── gfx/                      PBR procedural, shader bám bẩn/nước, Weather, AutoQuality
│   │   ├── maps/                     MapRegistry, Loader, Validator, SpawnManager
│   │   ├── multiplayer/              WebSocket client, Snapshot interpolation
│   │   ├── weapons/                  Quản lý súng, Recoil, ViewModel
│   │   ├── ui/                       Menu, Lobby, HUD, Radar 2D, Shop, Settings, Keybinds
│   │   └── audio/                    Web Audio API tổng hợp theo không gian 3D
│   ├── assets/maps/                  28 bản đồ JSON (đồng bộ từng byte với server/src/maps/)
│   ├── electron/                     Main/Preload/AssetStore cho bản cài Windows
│   └── test/                         Bộ kiểm thử tự động phía client
├── server/
│   ├── server.js                     HTTP tĩnh + WebSocket server (mặc định cổng 3000)
│   ├── src/
│   │   ├── combat/                   Hitscan, hitbox đầu/thân, xuyên tường, lag compensation
│   │   ├── game/                     Phòng, vòng đấu, va chạm, Bot 2.5D, lựu đạn
│   │   ├── maps/                     28 bản đồ JSON gốc
│   │   ├── rooms/                    Quản lý phòng, PIN 4 số, người chơi
│   │   └── security/                 Xác thực input & chống teleport/speed hack
│   └── test/                         Bộ kiểm thử tự động phía server
├── BENCHMARK.md                      Quy trình đo 9 kịch bản & mục tiêu GPU thật
├── CHANGELOG.md                      Nhật ký thay đổi theo phiên bản
└── render.yaml                       Cấu hình deploy Render
```

---

## 1. Chạy trên máy cá nhân / Trình duyệt

Yêu cầu **Node.js 18+**.

```bash
# Cài phụ thuộc (ở thư mục gốc và/hoặc server)
npm install
cd server && npm install && cd ..

# Build bundle client và khởi chạy server + game trên cổng 3000
node client/build.js
npm --prefix server start
```

Mở trình duyệt tới `http://localhost:3000`.

Trên Windows cũng có thể nhấp đúp:
- `run-local.bat`: khởi chạy server + client cục bộ.
- `run-server-lan.bat`: mở server cho mạng nội bộ LAN.
- `run-second-client.bat`: mở thêm cửa sổ client để thử 2 người trên cùng máy.
- `build-installer.bat`: đóng gói bộ cài Windows (`.exe`).

### 3 chế độ chơi từ menu chính
1. **Chơi một mình (Offline):** nhấn **Chơi một mình (Offline)** — tạo phòng tức thì không cần mạng/server, chọn 1 chạm `Solo 0 bot`, `1v1` hoặc `5v5` trên toàn bộ **28 bản đồ**.
2. **Mạng nội bộ (LAN):** một máy chạy `server` (mặc định cổng **3000**); người chơi khác chọn kiểu **Mạng nội bộ (LAN)** và nhập `IP:3000` (hoặc chỉ nhập IP, client tự thêm `:3000`).
3. **Online (Render / Internet):** chọn **Server Online (Render)** và nhập địa chỉ `wss://...`.

---

## 2. Điều khiển cơ bản

| Phím | Tác dụng |
|---|---|
| `W A S D` | Di chuyển |
| `Chuột` | Ngắm · Chuột trái: bắn · Chuột phải: ống ngắm / huỷ ném |
| `Space` / `Ctrl` | Nhảy / Ngồi |
| `Shift` | Đi chậm (giảm tản đạn & giảm tiếng bước chân) |
| `R` / `E` / `T` | Thay đạn / Mở cửa (Mansion) / Bật-tắt đèn phòng |
| `B` / `G` / `H` | Menu mua đồ / Lựu đạn nổ / Bom khói (giữ để ngắm quỹ đạo) |
| `1` `2` `3` / Lăn chuột | Đổi vũ khí |
| `Tab` | Bảng điểm |
| `F3` / `F4` | Bật-tắt bảng FPS/GPU/EnvFX · Chạy Benchmark 20 giây |
| `Esc` | Mở hộp xác nhận rời trận/phòng (hoặc đóng Cài đặt) |

*(Mọi phím đều đổi được trong **Cài đặt → Phím điều khiển**.)*

---

## 3. Kiểm thử tự động

```bash
# Client (14 nhóm test: foundation, core, keys, maps, offline, nade, assets, env, weaponkeys, proctex, gait, characterRig, hud, revive)
npm --prefix client test

# Server (9 nhóm test: economy, maps, bots 2.5D, scope, smoke, combat, mansion-doors, auto-knife, remote-airborne)
npm --prefix server test
```

> Lưu ý đồng bộ bản đồ: mọi file trong `server/src/maps/*.json` và `client/assets/maps/*.json` phải giống hệt nhau từng byte (được kiểm tự động trong `client/test/maps.mjs` và `client/test/core.mjs`).
