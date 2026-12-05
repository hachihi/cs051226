# Mansion update — source map reference

Nguồn tham khảo: `css-1198-cs_st_mansion.zip` (BSP version 20, `maps/cs_st_mansion.bsp`).

Phân tích entity từ BSP:
- 18 `info_player_terrorist`: spawn của Terrorists tập trung bên trong biệt thự.
- 24 `info_player_counterterrorist`: spawn Counter-Terrorists ở ngoài khu nhà.
- 11 `func_button` và 21 `light`: source map có tương tác công tắc/đèn theo khu vực.
- 2 `func_door_rotating`: source map có cửa xoay.
- Có `info_ladder`, `prop_physics_multiplayer`, vật dụng nội thất và đèn môi trường.

Bản HACHIHI chuyển bố cục sang hệ tọa độ nhỏ hơn, giữ quy tắc phe:
- Team A = Terrorists (xuất phát trong biệt thự).
- Team B = Counter-Terrorists (xuất phát ngoài tường).

Các phần được mở rộng trong bản này:
- Hành lang tầng hai chạy dọc theo chiều dài nhà.
- Bốn phòng ngủ hai bên hành lang, có đồ nội thất cơ bản.
- Hai chiếu nghỉ cầu thang và lan can hành lang.
- Bốn cửa gỗ bản lề, nhấn E khi đứng gần để mở/đóng; trạng thái được server phát cho mọi người.
- Cửa đóng có collider ở client và server; mở cửa thì collider được gỡ.
- Mạng nhện ở các góc tường/trần.
- Giữ nguyên map JSON hiện tại làm định dạng gameplay, client/server dùng cùng dữ liệu.

Lưu ý: BSP là bản đồ biên dịch, không có source VMF/texture/model pack đi kèm trong ZIP. Vì vậy đây là bản tái dựng dựa trên entity, spawn và bố cục tham chiếu; không phải chuyển đổi nguyên xi toàn bộ hình học và asset gốc.


## Đợt nâng cấp kiến trúc theo ảnh tham khảo (2026-11-29)
- Thay mái phẳng bằng mái hồi dốc màu slate có texture tôn/ngói tối, thêm diềm mái và ống khói.
- Tăng diện tích sân lát đá quanh hồ bơi bát giác; bổ sung các đoạn hedge cắt vuông tạo lối đi gấp khúc và nhà phụ có mái hồi.
- Thay sàn tầng hai kín bằng hai cánh sàn và hai cầu nối trước/sau, tạo giếng trời trung tâm có lan can bao quanh.
- Làm lại hai cầu thang đủ cao tới tầng hai, thêm chi tiết cột hiên, bậc tam cấp và khung cửa sổ.

## Phân biệt nguồn tham khảo
`css-1198-cs_st_mansion.zip` được dùng ở đợt tái dựng trước là bản `cs_st_mansion`/port CSS, không nên xem là bản gốc `cs_mansion` beta. Đợt classic-layout mới đối chiếu thêm ảnh tổng quan và gallery của `cs_mansion` cổ điển; xem `MANSION-CLASSIC-LAYOUT-UPDATE.md`. Hình học vẫn là bản tái dựng HACHIHI, không phải import nguyên BSP.
