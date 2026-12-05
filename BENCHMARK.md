# Benchmark AHIHI CS 0.11

## 1. Số liệu baseline (Chromium SwiftShader – CPU)
Các số dưới đây từ đợt đo 0.3 → 0.4 được chạy trong Chromium headless dùng CPU (**SwiftShader**), độ phân giải 480×270, 15 giây. **Không dùng FPS từ SwiftShader để kết luận hiệu năng GPU thật**; bảng này chỉ dùng để đối chiếu số lượng draw call và tam giác.

| Mức | Bản | FPS TB | Frame time trung vị | Draw call | Tam giác | Render Scale |
|---|---|---:|---:|---:|---:|---:|
| Low | 0.3 | 5.12 | 183 ms | 249 | 14 280 | 0.8 |
| Low | 0.4 | 5.07 | 200 ms | **90** | 15 810 | 0.9 |
| Medium | 0.3 | 2.13 | 433 ms | 515 | 30 095 | 1.0 |
| Medium | 0.4 | 2.46 | 400 ms | **165** | 26 565 | 1.0 |
| High | 0.3 | 1.22 | 800 ms | 1005 | 59 767 | 1.0 |
| High | 0.4 | 1.60 | 717 ms | **329** | 53 143 | 1.0 |

---

## 2. Mục tiêu hiệu năng GPU thật (phiên bản 0.11)
| Cấu hình mục tiêu | Độ phân giải | Preset | Mục tiêu FPS |
|---|---|---|---:|
| Intel UHD 630 tích hợp | 1920×1080 | Low / Auto | 45–60 FPS |
| NVIDIA GTX 1060 / 1650 | 1920×1080 | Medium | 60–100 FPS |
| NVIDIA RTX 3060 | 1920×1080 | High | 100–144 FPS |
| NVIDIA RTX 3060 | 1920×1080 | Medium / Competitive | 144 FPS ổn định |

---

## 3. Quy trình đo 9 kịch bản trên Windows GPU thật
Mở game (Electron bản cài Windows hoặc trình duyệt dùng GPU rời), đặt cùng cấu hình hiển thị, tắt V-Sync, giới hạn FPS = **Không giới hạn**, nhấn **F3** để theo dõi trực tiếp và **F4** để chạy benchmark **20 giây** (tự xuất JSON vào console và clipboard gồm `version`, `gpuName`, `mapId`, `avgFps`, `low1`, `low01`, `p50`, `p95`, `p99`, `calls`, `tris`, `loadMs`, `metrics`).

| # | Kịch bản đo | Bản đồ gợi ý | Chỉ số bắt buộc ghi nhận |
|---:|---|---|---|
| 1 | Chỉ có bản đồ (0 bot, đứng yên góc nhìn chuẩn) | `warehouse`, `mansion` | Avg / 1% low / P95 / Draw / Tris / `loadMs` |
| 2 | 10 người chơi (5v5 LAN/Online) | `warehouse` | Avg / 1% low / Ping / Jitter |
| 3 | 10 Bot (5v5 Offline/LAN) | `warehouse`, `mansion` | Avg / 1% low / CPU % / RAM MB |
| 4 | 10 người/Bot + đọ súng + tia lửa/vỏ đạn | `warehouse` | Avg / 1% low / 0.1% low / P99 |
| 5 | Cảnh nhiều bom khói & nổ (≥ 3 khói chồng nhau) | `warehouse` | Frame time P95 / P99 / EnvFX level |
| 6 | Cảnh tập trung nhiều nhân vật (10 nhân vật cùng khung) | `mansion` | Avg / Draw call / Bone/Skinned cost |
| 7 | Cảnh nhiều vật thể & bóng đổ (High/Ultra) | `mansion`, `angkor` | Avg / Shadow resolution / Draw |
| 8 | Chuyển liên tục 5 bản đồ khác nhau | `warehouse → mansion → bridge → giza → angkor` | `loadMs`, RAM trước/sau (kiểm tra rò rỉ) |
| 9 | Chơi liên tục 30 phút | `warehouse` + `mansion` | RAM đầu vs cuối trận, kiểm tra ổn định Auto Quality |

### Bảng ghi nhận kết quả đo trên máy thật
| Máy / GPU | Kịch bản | Preset | Độ phân giải | FPS TB | 1% low | 0.1% low | P95 (ms) | Draw | Tam giác | RAM (MB) |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| RTX 3060 (Windows) | #1 Warehouse | High | 1920×1080 | _chưa đo_ | _-_ | _-_ | _-_ | _-_ | _-_ | _-_ |
| GTX 1650 (Windows) | #3 Warehouse 10 Bot | Medium | 1920×1080 | _chưa đo_ | _-_ | _-_ | _-_ | _-_ | _-_ | _-_ |
| Intel UHD (Windows) | #3 Warehouse 10 Bot | Low | 1920×1080 | _chưa đo_ | _-_ | _-_ | _-_ | _-_ | _-_ | _-_ |

---

## 4. Kiểm thử tự động đã xác minh
- **Server (`cd server && npm test`)**: `economy`, `maps`, `bots` (bao gồm điều hướng đa tầng 2.5D trên `warehouse` và tầng 2 `mansion`), `scope`, `smoke` (WebSocket), `combat`, `mansion-doors`, `auto-knife`, `remote-airborne`.
- **Client (`cd client && npm test`)**: `foundation` (`FEATURES`, `EventBus`, `GameState`, `PerformanceMonitor`), `core` (Map Registry + validator + vật lý 30/60/144/240 FPS khớp server), `keys`, `maps` (28 bản đồ đồng bộ byte-với-server + leo cầu thang trong/ngoài & cửa sổ Mansion), `offline` (28 bản đồ Offline Solo), `nade`, `assets`, `env`, `weaponkeys`, `proctex`, `gait`, `characterRig`, `hud` (Radar 2D + Round Box + bomb sites trên 28 map), `revive`.
